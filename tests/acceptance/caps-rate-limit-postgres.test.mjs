import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import * as rl from "../../src/lib/rate-limit.ts";
import * as caps from "../../src/lib/caps.ts";

const HOOK_SRC = `
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    const rel = specifier.startsWith("./") || specifier.startsWith("../");
    if (rel && !/\\.[a-z]+$/i.test(specifier)) {
      for (const e of [".ts", "/index.ts"]) {
        try { return nextResolve(specifier + e, context); } catch {}
      }
    }
    return nextResolve(specifier, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));
const lib = (p) => import(pathToFileURL(join(process.cwd(), "src/lib", p)).href);

const DAY_MS = 86_400_000;
const sha = (s) => createHash("sha256").update(s).digest("hex");

// Fake postgres.js tag. daily_caps queries mimic the atomic upsert:
// no row -> insert count 1 and return it; count < cap -> +1 and return; else no row.
function fakeSql(opts = {}) {
  const caps = new Map();
  const calls = [];
  const sql = (strings, ...values) => {
    const text = strings.join("?");
    calls.push({ text, values });
    if (opts.fail) return Promise.reject(new Error("db down"));
    if (/daily_caps/i.test(text)) {
      const [kind, day, cap] = values;
      const key = `${kind}|${day}`;
      const cur = caps.get(key);
      if (cur === undefined) { caps.set(key, 1); return Promise.resolve([{ count: 1 }]); }
      if (cur < Number(cap)) { caps.set(key, cur + 1); return Promise.resolve([{ count: cur + 1 }]); }
      return Promise.resolve([]);
    }
    if (/rate_limit_hit/i.test(text)) {
      const rows = opts.rl ? opts.rl(values) : [{ allowed: true, count: 1, retry_after_ms: "0" }];
      return Promise.resolve(rows);
    }
    return Promise.reject(new Error("unexpected query: " + text));
  };
  sql.begin = (cb) => cb(sql);
  sql.calls = calls;
  sql.caps = caps;
  return sql;
}

function need(mod, names) {
  for (const n of names) assert.equal(typeof mod[n], "function", `exports ${n}`);
}

beforeEach(() => {
  mock.method(console, "warn", () => {});
  if (typeof caps.__resetCaps === "function") caps.__resetCaps();
});
afterEach(() => {
  mock.restoreAll();
  if (typeof caps.__resetCaps === "function") caps.__resetCaps();
});

// ---------- rate limits ----------

test("PostgresRateLimitStore calls rate_limit_hit with casts and the four params in order", async () => {
  need(rl, ["PostgresRateLimitStore", "rateLimit"]);
  assert.throws(() => new rl.PostgresRateLimitStore(undefined), TypeError);
  const sql = fakeSql({ rl: () => [{ allowed: true, count: "2", retry_after_ms: "0" }] });
  const store = new rl.PostgresRateLimitStore(sql);
  const r = await rl.rateLimit("waitlist:abc", { limit: 5, windowMs: 600_000, store, now: 1_000 });
  assert.deepEqual(r, { ok: true, remaining: 3, retryAfter: 0 });
  assert.equal(sql.calls.length, 1);
  const { text, values } = sql.calls[0];
  assert.match(text, /rate_limit_hit/);
  for (const c of ["::text", "::integer", "::bigint"]) assert.ok(text.includes(c), `query casts ${c}`);
  assert.deepEqual(values, ["waitlist:abc", 5, 600_000, 1_000]);
});

test("PostgresRateLimitStore parses bigint strings on deny and fails closed on bad rows or errors", async () => {
  need(rl, ["PostgresRateLimitStore", "rateLimit"]);
  const deny = new rl.PostgresRateLimitStore(fakeSql({ rl: () => [{ allowed: false, count: "5", retry_after_ms: "1500" }] }));
  assert.deepEqual(await rl.rateLimit("k", { limit: 5, windowMs: 60_000, store: deny, now: 0 }), { ok: false, remaining: 0, retryAfter: 2 });
  const bad = [
    [],
    [null],
    [{ allowed: "yes", count: 1, retry_after_ms: 0 }],
    [{ allowed: true, count: null, retry_after_ms: 0 }],
    [{ allowed: false, count: 1, retry_after_ms: "-5" }],
    [{ allowed: true, count: "NaN", retry_after_ms: 0 }],
  ];
  for (const rows of bad) {
    const s = new rl.PostgresRateLimitStore(fakeSql({ rl: () => rows }));
    await assert.rejects(s.hit("k", 1, 1000, 0), `rejects ${JSON.stringify(rows)}`);
  }
  await assert.rejects(new rl.PostgresRateLimitStore(fakeSql({ fail: true })).hit("k", 1, 1000, 0));
});

test("selectRateLimitStore picks postgres with sql, throws without it, memory otherwise", () => {
  need(rl, ["selectRateLimitStore", "PostgresRateLimitStore", "MemoryRateLimitStore"]);
  const sql = fakeSql();
  assert.ok(rl.selectRateLimitStore({ features: { supabase: false, postgres: true }, sql }) instanceof rl.PostgresRateLimitStore);
  assert.throws(() => rl.selectRateLimitStore({ features: { supabase: false, postgres: true } }), TypeError);
  assert.ok(rl.selectRateLimitStore({ features: { supabase: false, postgres: false }, sql }) instanceof rl.MemoryRateLimitStore);
});

// ---------- daily caps ----------

test("consumeDaily is async and the memory path still enforces the cap", async () => {
  const now = new Date("2026-12-09T12:00:00.000Z");
  const p = caps.consumeDaily("signup", 1, now);
  assert.ok(p instanceof Promise, "consumeDaily returns a Promise");
  assert.equal(await p, true);
  assert.equal(await caps.consumeDaily("signup", 1, now), false);
  const c = caps.allowConfirmationEmail("a@example.com", now);
  assert.ok(c instanceof Promise, "allowConfirmationEmail returns a Promise");
  assert.equal(await c, true);
  assert.equal(await caps.allowConfirmationEmail("A@example.com ", now), false);
});

test("Postgres caps: one atomic upsert with casts; N+1 concurrent consumes allow exactly N; denied calls do not increment", async () => {
  need(caps, ["PostgresCapsStore", "setCapsStore"]);
  const sql = fakeSql();
  caps.setCapsStore(new caps.PostgresCapsStore(sql));
  const now = new Date("2026-12-09T12:00:00.000Z");
  const results = await Promise.all(Array.from({ length: 4 }, () => caps.consumeDaily("signup", 3, now)));
  assert.equal(results.filter((x) => x === true).length, 3);
  assert.equal(results.filter((x) => x === false).length, 1);
  assert.equal(await caps.consumeDaily("signup", 3, now), false);
  assert.equal(sql.caps.get("signup|2026-12-09"), 3, "denied calls leave count at the cap");
  const q = sql.calls.find((c) => /daily_caps/i.test(c.text));
  assert.ok(q, "queries daily_caps");
  assert.match(q.text, /on conflict/i);
  assert.match(q.text, /returning/i);
  for (const c of ["::text", "::date", "::integer"]) assert.ok(q.text.includes(c), `upsert casts ${c}`);
  assert.deepEqual(q.values, ["signup", "2026-12-09", 3]);
  assert.ok(sql.calls.every((c) => !/^\s*select/i.test(c.text) || /rate_limit_hit/i.test(c.text)), "no read-then-write");
});

test("Postgres caps: UTC day rollover, cap 0 / invalid caps denied, DB error fails closed", async () => {
  need(caps, ["PostgresCapsStore", "setCapsStore"]);
  const sql = fakeSql();
  caps.setCapsStore(new caps.PostgresCapsStore(sql));
  assert.equal(await caps.consumeDaily("email", 1, new Date("2026-12-09T23:59:59.999Z")), true);
  assert.equal(await caps.consumeDaily("email", 1, new Date("2026-12-09T23:59:59.999Z")), false);
  assert.equal(await caps.consumeDaily("email", 1, new Date("2026-12-10T00:00:00.000Z")), true, "new UTC day");
  assert.equal(await caps.consumeDaily("event", 0, new Date("2026-12-09T08:00:00.000Z")), false, "cap 0 denied");
  assert.equal(await caps.consumeDaily("event", Number.NaN, new Date("2026-12-09T08:00:00.000Z")), false);
  assert.equal(await caps.consumeDaily("event", -1, new Date("2026-12-09T08:00:00.000Z")), false);
  assert.equal(sql.caps.get("event|2026-12-09"), undefined, "cap 0 never inserts a row");

  caps.setCapsStore(new caps.PostgresCapsStore(fakeSql({ fail: true })));
  assert.equal(await caps.consumeDaily("signup", 10, new Date()), false, "DB error denies");
  assert.equal(await caps.allowConfirmationEmail("a@example.com", new Date()), false, "DB error denies");
});

test("Postgres confirmation limit uses rate_limit_hit with confirm:<sha256>, limit 1, 24h, never the raw email", async () => {
  need(caps, ["PostgresCapsStore", "setCapsStore"]);
  let allowed = true;
  const sql = fakeSql({ rl: () => [{ allowed, count: 1, retry_after_ms: "0" }] });
  caps.setCapsStore(new caps.PostgresCapsStore(sql));
  const t = Date.parse("2026-12-09T10:00:00.000Z");
  assert.equal(await caps.allowConfirmationEmail(" Ana@Example.com ", new Date(t)), true);
  allowed = false;
  assert.equal(await caps.allowConfirmationEmail("ana@example.com", new Date(t)), false);
  const q = sql.calls.filter((c) => /rate_limit_hit/i.test(c.text));
  assert.equal(q.length, 2);
  for (const c of ["::text", "::integer", "::bigint"]) assert.ok(q[0].text.includes(c), `casts ${c}`);
  assert.deepEqual(q[0].values, [`confirm:${sha("ana@example.com")}`, 1, DAY_MS, t]);
  for (const c of sql.calls) {
    assert.ok(!/ana@example\.com/i.test(c.text + JSON.stringify(c.values)), "raw email never sent to the DB");
  }
});

test("selectCapsStore picks postgres with sql, throws without it, memory otherwise", () => {
  need(caps, ["selectCapsStore", "PostgresCapsStore", "MemoryCapsStore"]);
  assert.ok(caps.selectCapsStore({ features: { postgres: true }, sql: fakeSql() }) instanceof caps.PostgresCapsStore);
  assert.throws(() => caps.selectCapsStore({ features: { postgres: true } }), TypeError);
  assert.ok(caps.selectCapsStore({ features: { postgres: false } }) instanceof caps.MemoryCapsStore);
});

// ---------- callers await ----------

test("sendConfirmation awaits the async caps", async () => {
  need(caps, ["setCapsStore"]);
  const { sendConfirmation } = await lib("email/index.ts");
  const sent = [];
  const sender = { send: async (m) => { sent.push(m); } };
  const deps = { sender, cap: 10, now: new Date("2026-12-09T10:00:00Z"), log: () => {} };
  caps.setCapsStore({ consume: async () => false, allowConfirmation: async () => true });
  assert.equal(await sendConfirmation("waitlist", { email: "a@example.com" }, deps), false);
  caps.setCapsStore({ consume: async () => true, allowConfirmation: async () => false });
  assert.equal(await sendConfirmation("waitlist", { email: "a@example.com" }, deps), false);
  assert.equal(sent.length, 0, "nothing sent when a cap denies");
  caps.setCapsStore({ consume: async () => true, allowConfirmation: async () => true });
  assert.equal(await sendConfirmation("waitlist", { email: "a@example.com" }, deps), true);
  assert.equal(sent.length, 1);
});

test("handleWaitlist awaits the async signup cap", async () => {
  need(caps, ["setCapsStore"]);
  const { handleWaitlist } = await lib("forms.ts");
  let added = 0;
  const store = { addSignup: async () => { added++; } };
  caps.setCapsStore({ consume: async () => false, allowConfirmation: async () => true });
  const req = new Request("http://localhost/api/waitlist", { method: "POST", headers: { "x-real-ip": "203.0.113.9" } });
  const res = await handleWaitlist(req, { email: "cap@example.com" }, { store, signupCap: 5, trustProxy: false, ipSalt: "s", log: () => {} });
  assert.equal(res.status, 200);
  assert.equal(added, 0, "signup skipped when the cap store denies");
});
