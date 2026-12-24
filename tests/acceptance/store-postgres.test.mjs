import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const PG_TS = join(root, "src/lib/store/postgres.ts");
const INDEX_TS = join(root, "src/lib/store/index.ts");
const DB_URL = "postgres://placeholder@127.0.0.1:5432/synell_test";
const H = "a".repeat(64);

const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

for (const k of [
  "STORAGE_DRIVER", "ADMIN_PASSWORD_HASH", "ADMIN_SESSION_SECRET", "RESEND_API_KEY", "EMAIL_FROM",
  "SITE_URL", "TRUST_PROXY", "EMAIL_DAILY_CAP", "SIGNUP_DAILY_CAP", "EVENTS_DAILY_CAP",
  "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY",
]) delete process.env[k];
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = DB_URL;

const PG_STUB_SRC = `
export default function postgres(...args) {
  (globalThis.__pgCalls ??= []).push(args);
  if (globalThis.__pgThrowOnce) { globalThis.__pgThrowOnce = false; throw new Error("connect failed"); }
  const sql = globalThis.__pgFakeSql;
  if (!sql) throw new Error("no fake sql");
  return sql;
}
`;
const PG_STUB_URL = "data:text/javascript," + encodeURIComponent(PG_STUB_SRC);

const HOOK_SRC = `
import { registerHooks } from "node:module";
globalThis.__resolved = [];
const PG = ${JSON.stringify(PG_STUB_URL)};
registerHooks({
  resolve(specifier, context, nextResolve) {
    globalThis.__resolved.push(specifier);
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if (specifier === "postgres") return { url: PG, shortCircuit: true };
    let r;
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
      try { r = nextResolve(specifier + ".ts", context); } catch {}
      if (!r) { try { r = nextResolve(specifier + "/index.ts", context); } catch {} }
    }
    if (!r) r = nextResolve(specifier, context);
    globalThis.__resolved.push(r.url);
    return r;
  },
});
`;
const HOOK_URL = "data:text/javascript," + encodeURIComponent(HOOK_SRC);
await import(HOOK_URL);

// ---------- fake postgres.js tagged-template client ----------
function makeSql(handler) {
  const state = { calls: [], begins: 0, inTx: false };
  const isTpl = (x) => Array.isArray(x) && Array.isArray(x.raw);
  function build(strings, values) {
    let text = strings[0];
    const flat = [];
    values.forEach((v, i) => {
      if (v && v.__frag) { text += v.text; flat.push(...v.values); }
      else if (v && v.__helper) { text += " (helper) "; flat.push(...v.values); }
      else { flat.push(v); text += "$" + flat.length; }
      text += strings[i + 1];
    });
    return { text, values: flat };
  }
  function sql(first, ...rest) {
    if (isTpl(first)) {
      const { text, values } = build(first, rest);
      const norm = text.replace(/\s+/g, " ").trim().toLowerCase();
      let p = null;
      const q = {
        __frag: true,
        text,
        values,
        then(res, rej) {
          if (!p) {
            p = new Promise((resolve) => {
              const call = { text: norm, values, inTx: state.inTx };
              state.calls.push(call);
              const out = handler(norm, values, call);
              const rows = Array.isArray(out) ? out : [];
              const result = rows.map((r) => ({ ...r }));
              result.count = rows.length;
              resolve(result);
            });
          }
          return p.then(res, rej);
        },
        catch(rej) { return this.then(undefined, rej); },
        finally(f) { return this.then((v) => { f(); return v; }, (e) => { f(); throw e; }); },
      };
      return q;
    }
    const toVals = (x) => (x && typeof x === "object" ? Object.values(x) : [x]);
    const vals = Array.isArray(first) ? first.flatMap(toVals) : toVals(first);
    return { __helper: true, values: vals };
  }
  sql.begin = async (a, b) => {
    const cb = typeof a === "function" ? a : b;
    state.begins++;
    state.inTx = true;
    try {
      return await cb(sql);
    } finally {
      state.inTx = false;
    }
  };
  sql.end = async () => {};
  return { sql, state };
}

async function loadPg() {
  assert.ok(existsSync(PG_TS), "src/lib/store/postgres.ts should exist");
  const mod = await import(pathToFileURL(PG_TS).href);
  assert.equal(typeof mod.createPostgresStore, "function", "postgres.ts exports createPostgresStore");
  return mod;
}

const NOW = "2026-03-10T12:00:00.000Z";
const now = () => new Date(NOW);
const pgErr = (code, message = "boom") => Object.assign(new Error(message), { code });

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

test("postgres.ts: server-only first, env via ../env, lazy postgres import, transaction for prune", () => {
  assert.ok(existsSync(PG_TS), "src/lib/store/postgres.ts should exist");
  const src = stripComments(readFileSync(PG_TS, "utf8"));
  const first = src.match(/^\s*import\b[^\n]*/m);
  assert.ok(first, "has imports");
  assert.match(first[0], /^\s*import\s+["']server-only["']/, "first import is server-only");
  assert.match(src, /from\s+["']\.\.\/env(?:\.ts)?["']/, "reads config via ../env");
  assert.doesNotMatch(src, /process\.env/, "no direct process.env access");
  assert.doesNotMatch(src, /^\s*import\s+(?!type\b)[^;]*from\s*["']postgres["']/m, "no static runtime import of postgres");
  assert.match(src, /import\(\s*(?:\/\*[^*]*\*\/\s*)?["']postgres["']\s*\)/, "postgres is imported lazily");
  assert.match(src, /\.begin\s*\(/, "pruneEvents uses sql.begin");
  assert.doesNotMatch(src, /\.unsafe\s*\(/, "no sql.unsafe");
});

test("counts convert the bigint string from count(*) to a number", async () => {
  const { createPostgresStore } = await loadPg();
  const { sql } = makeSql((t) => {
    assert.match(t, /count\(/, "count uses count(*)");
    if (t.includes("waitlist_signups")) return [{ count: "3" }];
    if (t.includes("interview_requests")) return [{ count: "5" }];
    if (t.includes("analytics_events")) return [{ count: "7" }];
    return [];
  });
  const store = createPostgresStore({ sql, now });
  assert.strictEqual(await store.countSignups(), 3);
  assert.strictEqual(await store.countInterviews(), 5);
  assert.strictEqual(await store.countEvents(), 7);
});

test("addSignup normalizes the email and maps the returned row with ISO dates", async () => {
  const { createPostgresStore } = await loadPg();
  const { sql, state } = makeSql((t) => {
    if (t.startsWith("insert")) {
      assert.ok(t.includes("waitlist_signups"));
      return [{ id: "s1", email: "mixed@example.com", created_at: new Date(NOW) }];
    }
    return [];
  });
  const store = createPostgresStore({ sql, now });
  const r = await store.addSignup({ email: "  Mixed@Example.COM " });
  assert.deepEqual(r, { created: true, signup: { id: "s1", email: "mixed@example.com", createdAt: NOW } });
  const inserts = state.calls.filter((c) => c.text.startsWith("insert"));
  assert.equal(inserts.length, 1, "one insert");
  assert.ok(inserts[0].values.includes("mixed@example.com"), "normalized email is sent");
  assert.ok(!state.calls.some((c) => c.values.includes("  Mixed@Example.COM ")), "raw email never sent");
});

test("addSignup conflict (insert returns no row) resolves to the existing signup", async () => {
  const { createPostgresStore } = await loadPg();
  let inserted = false;
  const existing = { id: "existing", email: "race@example.com", created_at: new Date("2026-03-10T11:59:00Z") };
  const { sql, state } = makeSql((t) => {
    if (t.startsWith("insert")) { inserted = true; return []; }
    if (t.startsWith("select")) return inserted ? [existing] : [];
    return [];
  });
  const store = createPostgresStore({ sql, now });
  const r = await store.addSignup({ email: "Race@Example.com" });
  assert.equal(inserted, true, "an insert was attempted");
  assert.deepEqual(r, { created: false, signup: { id: "existing", email: "race@example.com", createdAt: "2026-03-10T11:59:00.000Z" } });
  const selects = state.calls.filter((c) => c.text.startsWith("select"));
  assert.ok(selects.every((c) => !c.values.includes("Race@Example.com")), "lookups use the normalized email");
});

test("listSignups fetches limit+1, maps dates and returns an offset cursor; limit is clamped", async () => {
  const { createPostgresStore } = await loadPg();
  const rows = [
    { id: "c", email: "c@example.com", created_at: new Date("2026-03-10T12:02:00Z") },
    { id: "b", email: "b@example.com", created_at: new Date("2026-03-10T12:01:00Z") },
    { id: "a", email: "a@example.com", created_at: new Date("2026-03-10T12:00:00Z") },
  ];
  const { sql, state } = makeSql((t) => (t.includes("waitlist_signups") ? rows : []));
  const store = createPostgresStore({ sql, now });
  const p = await store.listSignups({ limit: 2 });
  assert.deepEqual(p, {
    items: [
      { id: "c", email: "c@example.com", createdAt: "2026-03-10T12:02:00.000Z" },
      { id: "b", email: "b@example.com", createdAt: "2026-03-10T12:01:00.000Z" },
    ],
    nextCursor: "2",
  });
  await store.listSignups({ limit: 9999 });
  const last = state.calls[state.calls.length - 1];
  assert.ok(last.values.includes(201), "limit clamps to 200 (+1 probe row)");
});

test("listEvents and listInterviews map snake_case rows to the camelCase types", async () => {
  const { createPostgresStore } = await loadPg();
  const { sql } = makeSql((t) => {
    if (t.includes("analytics_events")) return [
      { id: "e1", name: "cta_click", path: "/", label: "hero", visitor_hash: H, created_at: new Date(NOW) },
      { id: "e2", name: "pageview", path: "/faq", label: null, visitor_hash: null, created_at: new Date(NOW) },
    ];
    if (t.includes("interview_requests")) return [
      { id: "i1", name: "Pat", email: "pat@example.com", role: "parent", age_range: "12-14", status: "contacted", created_at: new Date(NOW) },
    ];
    return [];
  });
  const store = createPostgresStore({ sql, now });
  const ev = await store.listEvents({ limit: 10 });
  assert.deepStrictEqual(ev.items, [
    { id: "e1", type: "cta_click", path: "/", label: "hero", visitorHash: H, createdAt: NOW },
    { id: "e2", type: "pageview", path: "/faq", visitorHash: null, createdAt: NOW },
  ]);
  assert.equal(ev.nextCursor, null);
  const iv = await store.listInterviews({ limit: 10 });
  assert.deepStrictEqual(iv.items, [
    { id: "i1", name: "Pat", email: "pat@example.com", role: "parent", ageRange: "12-14", status: "contacted", createdAt: NOW },
  ]);
});

test("updateInterviewStatus returns null for an unknown id and the mapped row otherwise", async () => {
  const { createPostgresStore } = await loadPg();
  const { sql, state } = makeSql((t, v) => {
    if (!t.startsWith("update")) return [];
    if (v.includes("missing")) return [];
    return [{ id: "i1", name: "Sam", email: "sam@example.com", role: "parent", age_range: "15-17", status: "scheduled", created_at: new Date(NOW) }];
  });
  const store = createPostgresStore({ sql, now });
  assert.equal(await store.updateInterviewStatus("missing", "done"), null);
  const upd = await store.updateInterviewStatus("i1", "scheduled");
  assert.deepStrictEqual(upd, { id: "i1", name: "Sam", email: "sam@example.com", role: "parent", ageRange: "15-17", status: "scheduled", createdAt: NOW });
  const u = state.calls.filter((c) => c.text.startsWith("update"));
  assert.ok(u[1].values.includes("scheduled") && u[1].values.includes("i1"));
});

test("addEvent validates before any query and maps the inserted row", async () => {
  const { createPostgresStore } = await loadPg();
  const { sql, state } = makeSql((t) =>
    t.startsWith("insert") ? [{ id: "e9", name: "pageview", path: "/faq", label: null, visitor_hash: H, created_at: new Date(NOW) }] : []
  );
  const store = createPostgresStore({ sql, now });
  await assert.rejects(Promise.resolve().then(() => store.addEvent({ type: "pageview", path: "/", visitorHash: "not-a-hash" })));
  await assert.rejects(Promise.resolve().then(() => store.addEvent({ type: "nope", path: "/", visitorHash: H })));
  assert.equal(state.calls.length, 0, "invalid events never reach the database");
  const ev = await store.addEvent({ type: "pageview", path: "/faq", visitorHash: H });
  assert.deepStrictEqual(ev, { id: "e9", type: "pageview", path: "/faq", visitorHash: H, createdAt: NOW });
  const ins = state.calls.find((c) => c.text.startsWith("insert"));
  assert.ok(ins.text.includes("analytics_events"));
  assert.ok(ins.values.includes("pageview") && ins.values.includes("/faq") && ins.values.includes(H));
});

test("eventSummary on an empty database is zero-filled per UTC day", async () => {
  const { createPostgresStore } = await loadPg();
  const { sql } = makeSql(() => []);
  const store = createPostgresStore({ sql, now });
  const sum = await store.eventSummary({ days: 3 });
  assert.deepStrictEqual(sum, {
    days: 3,
    total: 0,
    byDay: [
      { day: "2026-03-08", count: 0 },
      { day: "2026-03-09", count: 0 },
      { day: "2026-03-10", count: 0 },
    ],
    byPath: [],
    ctaClicks: [],
    uniqueVisitors: 0,
    waitlistSubmitted: 0,
    interactiveCompleted: 0,
  });
});

test("eventSummary treats a missing analytics_rollups table as empty but surfaces other errors", async () => {
  const { createPostgresStore } = await loadPg();
  const missing = makeSql((t) => {
    if (t.includes("analytics_rollups")) throw pgErr("42P01", 'relation "analytics_rollups" does not exist');
    return [];
  });
  const sum = await createPostgresStore({ sql: missing.sql, now }).eventSummary({ days: 2 });
  assert.equal(sum.total, 0);
  assert.deepEqual(sum.byDay.map((d) => d.day), ["2026-03-09", "2026-03-10"]);

  const broken = makeSql((t) => {
    if (t.includes("analytics_events")) throw pgErr("XX000");
    return [];
  });
  await assert.rejects(createPostgresStore({ sql: broken.sql, now }).eventSummary({ days: 2 }));
});

function pruneHandler(n, opts = {}) {
  return (t) => {
    if (t.includes("delete")) {
      if (opts.fail) throw pgErr("XX000", "delete failed");
      if (/count\(/.test(t)) return [{ count: String(n) }];
      return Array.from({ length: n }, (_, i) => ({ name: "pageview", path: "/", label: null, created_at: new Date("2026-01-01T00:00:00Z"), id: `d${i}` }));
    }
    return [];
  };
}

test("pruneEvents runs its writes in one sql.begin transaction and returns the pruned count", async () => {
  const { createPostgresStore } = await loadPg();
  const cutoff = new Date("2026-01-10T00:00:00Z");
  const { sql, state } = makeSql(pruneHandler(3));
  const res = await createPostgresStore({ sql, now }).pruneEvents(cutoff);
  assert.deepStrictEqual(res, { pruned: 3 });
  assert.equal(state.begins, 1, "one transaction");
  const writes = state.calls.filter((c) => c.text.includes("delete") || /insert into (?:public\.)?analytics_rollups/.test(c.text));
  assert.ok(writes.some((c) => c.text.includes("delete") && c.text.includes("analytics_events")), "old events are deleted");
  assert.ok(writes.some((c) => c.text.includes("analytics_rollups")), "rollups are upserted");
  assert.ok(writes.every((c) => c.inTx), "rollup upsert and delete run inside sql.begin");
  const usesCutoff = state.calls.some((c) => c.inTx && c.values.some((v) => (v instanceof Date ? v.getTime() === cutoff.getTime() : v === cutoff.toISOString())));
  assert.ok(usesCutoff, "the cutoff is passed as a parameter");
});

test("pruneEvents with nothing old returns 0, and a failing delete rejects", async () => {
  const { createPostgresStore } = await loadPg();
  const cutoff = new Date("2026-01-10T00:00:00Z");
  const zero = makeSql(pruneHandler(0));
  assert.deepStrictEqual(await createPostgresStore({ sql: zero.sql, now }).pruneEvents(cutoff), { pruned: 0 });
  const bad = makeSql(pruneHandler(2, { fail: true }));
  await assert.rejects(createPostgresStore({ sql: bad.sql, now }).pruneEvents(cutoff));
  assert.equal(bad.state.begins, 1, "the failure happened inside the transaction");
});

test("default client: postgres is imported lazily with env DATABASE_URL, cached, and retried after a failure", async () => {
  const { createPostgresStore } = await loadPg();
  const { sql } = makeSql((t) => (t.includes("count(") ? [{ count: "2" }] : []));
  globalThis.__pgFakeSql = sql;
  globalThis.__pgCalls = [];
  try {
    const store = createPostgresStore({ now });
    assert.equal(globalThis.__pgCalls.length, 0, "creating the store does not connect");
    globalThis.__pgThrowOnce = true;
    await assert.rejects(store.countSignups());
    assert.strictEqual(await store.countSignups(), 2);
    assert.strictEqual(await store.countEvents(), 2);
    assert.equal(globalThis.__pgCalls.length, 2, "one failed attempt, then one cached client");
    assert.equal(globalThis.__pgCalls[1][0], DB_URL, "connects with env.DATABASE_URL");
  } finally {
    delete globalThis.__pgFakeSql;
    globalThis.__pgThrowOnce = false;
  }
});

// ---------- index.ts wiring (child processes) ----------
function runChild(envVars) {
  const cwd = mkdtempSync(join(tmpdir(), "store-pg-"));
  tmpDirs.push(cwd);
  const script = `
import { existsSync } from "node:fs";
function sql(strings, ...v) { return Promise.resolve(Object.assign([{ count: "4" }], { count: 1 })); }
sql.begin = async (cb) => cb(sql);
sql.end = async () => {};
globalThis.__pgFakeSql = sql;
const m = await import(${JSON.stringify(pathToFileURL(INDEX_TS).href)});
const out = {};
out.status = m.storageStatus();
const [a, b] = await Promise.all([m.getStore(), m.getStore()]);
out.same = a === b;
out.count = await a.countSignups();
out.pgCalls = (globalThis.__pgCalls ?? []).map((c) => c[0]);
out.dataDir = existsSync(".data");
out.postgresTsLoaded = globalThis.__resolved.some((s) => /\\/store\\/postgres\\.ts$/.test(s));
process.stdout.write("RESULT" + JSON.stringify(out));
`;
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", "--import", HOOK_URL, "--input-type=module", "-e", script],
    { cwd, env: { PATH: process.env.PATH ?? "", ...envVars }, encoding: "utf8", timeout: 60_000 }
  );
  const idx = r.stdout.indexOf("RESULT");
  return { status: r.status, stderr: r.stderr, out: idx >= 0 ? JSON.parse(r.stdout.slice(idx + 6)) : null };
}

function okChild(envVars) {
  const r = runChild(envVars);
  assert.equal(r.status, 0, `child failed: ${r.stderr}`);
  assert.ok(r.out, `no result: ${r.stderr}`);
  return r;
}

test("index: STORAGE_DRIVER=postgres uses the postgres store with DATABASE_URL", () => {
  const { out } = okChild({ NODE_ENV: "test", STORAGE_DRIVER: "postgres", DATABASE_URL: DB_URL });
  assert.deepEqual(out.status, { driver: "postgres", persistent: true });
  assert.equal(out.same, true, "concurrent getStore() calls share one store");
  assert.equal(out.postgresTsLoaded, true, "postgres.ts is loaded");
  assert.strictEqual(out.count, 4, "queries go through the postgres client");
  assert.deepEqual(out.pgCalls, [DB_URL]);
  assert.equal(out.dataDir, false, "no file storage");
});

test("index: production with only DATABASE_URL picks postgres, with no file fallback or warning", () => {
  const { out, stderr } = okChild({ NODE_ENV: "production", SITE_URL: "https://synell.example", DATABASE_URL: DB_URL });
  assert.deepEqual(out.status, { driver: "postgres", persistent: true });
  assert.strictEqual(out.count, 4);
  assert.equal(out.dataDir, false);
  assert.doesNotMatch(stderr, /file storage/i);
});

test("index: production STORAGE_DRIVER=postgres uses postgres", () => {
  const { out } = okChild({ NODE_ENV: "production", SITE_URL: "https://synell.example", STORAGE_DRIVER: "postgres", DATABASE_URL: DB_URL });
  assert.deepEqual(out.status, { driver: "postgres", persistent: true });
  assert.equal(out.postgresTsLoaded, true);
});

test("index: STORAGE_DRIVER=postgres without DATABASE_URL fails with a clear error", () => {
  const r = runChild({ NODE_ENV: "test", STORAGE_DRIVER: "postgres" });
  assert.notEqual(r.status, 0, "must not start");
  assert.match(r.stderr, /DATABASE_URL/);
});

test("index: development with no env keeps file storage and never loads postgres.ts", () => {
  const { out } = okChild({});
  assert.deepEqual(out.status, { driver: "file", persistent: true });
  assert.equal(out.postgresTsLoaded, false);
  assert.deepEqual(out.pgCalls, []);
});
