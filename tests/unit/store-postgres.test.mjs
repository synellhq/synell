import { test, after } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { runStoreContract } from "./store-contract.mjs";

const HOOK_SRC = `
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    let r;
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
      try { r = nextResolve(specifier + ".ts", context); } catch {}
      if (!r) { try { r = nextResolve(specifier + "/index.ts", context); } catch {} }
    }
    if (!r) r = nextResolve(specifier, context);
    return r;
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));

const { createPostgresStore } = await import(pathToFileURL(join(process.cwd(), "src/lib/store/postgres.ts")).href);

const H = "a".repeat(64);
const NOW = "2026-03-10T12:00:00.000Z";
const now = () => new Date(NOW);
const pgErr = (code, message = "boom") => Object.assign(new Error(message), { code });

// Minimal fake postgres.js tagged-template client (modelled on the acceptance test).
function makeSql(handler) {
  const state = { calls: [], begins: 0, inTx: false };
  function sql(strings, ...values) {
    const text = strings.join("$").replace(/\s+/g, " ").trim().toLowerCase();
    return {
      then(res, rej) {
        return new Promise((resolve) => {
          const call = { text, values, inTx: state.inTx };
          state.calls.push(call);
          const out = handler(text, values, call);
          const rows = (Array.isArray(out) ? out : []).map((r) => ({ ...r }));
          rows.count = rows.length;
          resolve(rows);
        }).then(res, rej);
      },
    };
  }
  sql.begin = async (cb) => {
    state.begins++;
    state.inTx = true;
    try {
      return await cb(sql);
    } finally {
      state.inTx = false;
    }
  };
  return { sql, state };
}

test("fake: a duplicate email (empty insert result) returns the existing row", async () => {
  const existing = { id: "s0", email: "dup@example.com", created_at: new Date("2026-03-01T00:00:00Z") };
  const { sql } = makeSql((t) => (t.startsWith("select") ? [existing] : []));
  const r = await createPostgresStore({ sql, now }).addSignup({ email: " DUP@example.com" });
  assert.deepEqual(r, { created: false, signup: { id: "s0", email: "dup@example.com", createdAt: "2026-03-01T00:00:00.000Z" } });
});

test("fake: counts convert count(*) strings to numbers", async () => {
  const { sql } = makeSql(() => [{ count: "12" }]);
  const store = createPostgresStore({ sql, now });
  assert.strictEqual(await store.countSignups(), 12);
  assert.strictEqual(await store.countEvents(), 12);
});

test("fake: Date values map to ISO strings", async () => {
  const { sql } = makeSql(() => [
    { id: "e1", name: "pageview", path: "/", label: null, visitor_hash: H, created_at: new Date(NOW) },
  ]);
  const ev = await createPostgresStore({ sql, now }).addEvent({ type: "pageview", path: "/", visitorHash: H });
  assert.equal(ev.createdAt, NOW);
});

test("fake: empty database summary is zero-filled", async () => {
  const { sql } = makeSql(() => []);
  const sum = await createPostgresStore({ sql, now }).eventSummary({ days: 2 });
  assert.deepStrictEqual(sum.byDay, [
    { day: "2026-03-09", count: 0 },
    { day: "2026-03-10", count: 0 },
  ]);
  assert.equal(sum.total, 0);
  assert.equal(sum.uniqueVisitors, 0);
});

test("fake: a missing rollups table reads as empty; rollups add to counts but not visitors", async () => {
  const missing = makeSql((t) => {
    if (t.includes("analytics_rollups")) throw pgErr("42P01");
    return [{ name: "pageview", path: "/", label: null, visitor_hash: H, created_at: new Date(NOW) }];
  });
  const a = await createPostgresStore({ sql: missing.sql, now }).eventSummary({ days: 1 });
  assert.equal(a.total, 1);

  const withRollups = makeSql((t) => {
    if (t.includes("analytics_rollups")) return [{ day: "2026-03-10", name: "cta_click", path: "/", label: "", count: "4" }];
    return [];
  });
  const b = await createPostgresStore({ sql: withRollups.sql, now }).eventSummary({ days: 1 });
  assert.equal(b.total, 4);
  assert.deepEqual(b.ctaClicks, [{ label: "(none)", count: 4 }]);
  assert.equal(b.uniqueVisitors, 0);

  const broken = makeSql((t) => {
    if (t.includes("analytics_rollups")) throw pgErr("42501");
    return [];
  });
  await assert.rejects(createPostgresStore({ sql: broken.sql, now }).eventSummary({ days: 1 }));
});

test("fake: updateInterviewStatus treats a malformed uuid (22P02) as not found", async () => {
  const { sql } = makeSql(() => {
    throw pgErr("22P02");
  });
  assert.equal(await createPostgresStore({ sql, now }).updateInterviewStatus("nope", "done"), null);
});

test("fake: pruneEvents runs inside begin and returns the deleted count", async () => {
  const cutoff = new Date("2026-01-01T00:00:00Z");
  const { sql, state } = makeSql((t) => (t.startsWith("delete") ? [{ id: "1" }, { id: "2" }] : []));
  assert.deepStrictEqual(await createPostgresStore({ sql, now }).pruneEvents(cutoff), { pruned: 2 });
  assert.equal(state.begins, 1);
  assert.ok(state.calls.length === 2 && state.calls.every((c) => c.inTx));
  assert.ok(state.calls[0].text.startsWith("insert into analytics_rollups"));
  assert.ok(state.calls.every((c) => c.values.includes(cutoff)));
});

test("fake: a failing query rejects", async () => {
  const { sql } = makeSql(() => {
    throw pgErr("XX000");
  });
  const store = createPostgresStore({ sql, now });
  await assert.rejects(store.countSignups());
  await assert.rejects(store.pruneEvents(new Date()));
});

// ---------- live contract (only against a *test* database) ----------
const url = process.env.DATABASE_URL;
let isTestDb = false;
try {
  isTestDb = Boolean(url) && /test/i.test(new URL(url).pathname);
} catch {
  isTestDb = false;
}

if (isTestDb) {
  const sql = (await import("postgres")).default(url, { max: 1, onnotice: () => {} });
  after(() => sql.end());
  // Test fixture only: db/migrations does not create analytics_rollups yet.
  await sql`
    create table if not exists analytics_rollups (
      day date not null,
      name text not null check (name in ('pageview', 'cta_click', 'waitlist_submitted', 'interview_submitted', 'interactive_completed', 'sources_opened')),
      path text not null check (char_length(path) <= 512),
      label text not null default '' check (char_length(label) <= 64),
      count bigint not null check (count >= 0),
      primary key (day, name, path, label)
    )`;

  runStoreContract("postgres store (live)", async ({ now }) => {
    await sql`truncate waitlist_signups, interview_requests, analytics_events, analytics_rollups`;
    return createPostgresStore({ sql, now });
  });

  test("postgres store (live): concurrent addSignup with the same email creates once", async () => {
    await sql`truncate waitlist_signups`;
    const store = createPostgresStore({ sql });
    const [a, b] = await Promise.all([
      store.addSignup({ email: "race@example.com" }),
      store.addSignup({ email: "RACE@example.com" }),
    ]);
    assert.equal([a, b].filter((r) => r.created).length, 1);
    assert.equal(a.signup.id, b.signup.id);
  });
} else {
  test.skip("postgres contract: DATABASE_URL not set (or not a *test* database)");
}
