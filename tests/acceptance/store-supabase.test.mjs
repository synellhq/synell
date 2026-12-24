import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { runStoreContract } from "../unit/store-contract.mjs";

const root = process.cwd();
const SUPA_TS = join(root, "src/lib/store/supabase.ts");
const INDEX_TS = join(root, "src/lib/store/index.ts");
const URL_ = "https://placeholder.supabase.co";
const KEY = "placeholder-service-role-key-0123456789";

const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

for (const k of [
  "STORAGE_DRIVER", "ADMIN_PASSWORD_HASH", "ADMIN_SESSION_SECRET", "RESEND_API_KEY", "EMAIL_FROM",
  "SITE_URL", "TRUST_PROXY", "EMAIL_DAILY_CAP", "SIGNUP_DAILY_CAP", "EVENTS_DAILY_CAP",
]) delete process.env[k];
process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = URL_;
process.env.SUPABASE_SERVICE_ROLE_KEY = KEY;

const SUPA_STUB_SRC = `
export function createClient(...args) {
  (globalThis.__supaCreateCalls ??= []).push(args);
  return globalThis.__supaFakeClient ?? { from() { throw new Error("no fake client"); } };
}
export class SupabaseClient {}
export default { createClient, SupabaseClient };
`;
const SUPA_STUB_URL = "data:text/javascript," + encodeURIComponent(SUPA_STUB_SRC);

const HOOK_SRC = `
import { registerHooks } from "node:module";
globalThis.__resolved = [];
const SUPA = ${JSON.stringify(SUPA_STUB_URL)};
registerHooks({
  resolve(specifier, context, nextResolve) {
    globalThis.__resolved.push(specifier);
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if (specifier === "@supabase/supabase-js") return { url: SUPA, shortCircuit: true };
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

// ---------- fake supabase-js client (PostgREST builder semantics) ----------
function makeFake() {
  const tables = { waitlist_signups: [], interview_requests: [], analytics_events: [] };
  const UNIQUE = { waitlist_signups: ["email"] };
  const state = { tables, failNext: null, nullCount: false, beforeInsert: null };
  let seq = 0;
  const norm = (v) => (v instanceof Date ? v.toISOString() : v);
  const cmp = (a, b) => {
    const x = String(norm(a));
    const y = String(norm(b));
    return x < y ? -1 : x > y ? 1 : 0;
  };
  const PGRST116 = { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" };

  function finish(q, list, count) {
    if (q.op !== "select" && !q.returning) return { data: null, error: null, count: null };
    if (q.mode === "single") {
      if (list.length !== 1) return { data: null, error: PGRST116, count };
      return { data: list[0], error: null, count };
    }
    if (q.mode === "maybe") {
      if (list.length > 1) return { data: null, error: PGRST116, count };
      return { data: list[0] ?? null, error: null, count };
    }
    return { data: list, error: null, count };
  }

  function run(q) {
    if (state.failNext) {
      const error = state.failNext;
      state.failNext = null;
      return { data: null, error, count: null };
    }
    const rows = tables[q.table];
    if (!rows) return { data: null, error: { code: "42P01", message: `relation "${q.table}" does not exist` }, count: null };
    if (q.op === "insert") {
      const out = [];
      for (const input of q.payload) {
        if (state.beforeInsert) state.beforeInsert(q.table, input, tables);
        const row = { ...input };
        if (row.id === undefined) row.id = `gen-${++seq}`;
        if (row.created_at === undefined) row.created_at = "1970-01-01T00:00:00.000Z";
        for (const col of UNIQUE[q.table] ?? []) {
          if (rows.some((r) => r[col] === row[col])) {
            return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint", details: `Key (${col}) already exists.` }, count: null };
          }
        }
        out.push(row);
      }
      rows.push(...out);
      return finish(q, out.map((r) => ({ ...r })), null);
    }
    const matched = rows.filter((r) => q.filters.every((f) => f(r)));
    if (q.op === "update") {
      for (const r of matched) Object.assign(r, q.payload);
      return finish(q, matched.map((r) => ({ ...r })), null);
    }
    const indexed = matched.map((r) => ({ r, i: rows.indexOf(r) }));
    if (q.orders.length) {
      indexed.sort((a, b) => {
        for (const o of q.orders) {
          const c = cmp(a.r[o.col], b.r[o.col]);
          if (c) return o.asc ? c : -c;
        }
        return a.i - b.i;
      });
    }
    let list = indexed.map((x) => ({ ...x.r }));
    const total = list.length;
    if (q.rangeFrom !== null) list = list.slice(q.rangeFrom, q.rangeTo + 1);
    if (q.limitN !== null) list = list.slice(0, q.limitN);
    const count = q.count === "exact" ? (state.nullCount ? null : total) : null;
    if (q.head) return { data: null, error: null, count };
    return finish(q, list, count);
  }

  class Query {
    constructor(table) {
      this.table = table;
      this.op = "select";
      this.payload = null;
      this.filters = [];
      this.orders = [];
      this.rangeFrom = null;
      this.rangeTo = null;
      this.limitN = null;
      this.mode = null;
      this.returning = false;
      this.count = null;
      this.head = false;
    }
    select(_cols = "*", opts = {}) {
      if (this.op === "select") {
        this.count = opts?.count ?? null;
        this.head = !!opts?.head;
      } else this.returning = true;
      return this;
    }
    insert(rows) { this.op = "insert"; this.payload = Array.isArray(rows) ? rows : [rows]; return this; }
    update(patch) { this.op = "update"; this.payload = { ...patch }; return this; }
    eq(c, v) { this.filters.push((r) => cmp(r[c], v) === 0); return this; }
    neq(c, v) { this.filters.push((r) => cmp(r[c], v) !== 0); return this; }
    gt(c, v) { this.filters.push((r) => cmp(r[c], v) > 0); return this; }
    gte(c, v) { this.filters.push((r) => cmp(r[c], v) >= 0); return this; }
    lt(c, v) { this.filters.push((r) => cmp(r[c], v) < 0); return this; }
    lte(c, v) { this.filters.push((r) => cmp(r[c], v) <= 0); return this; }
    in(c, arr) { this.filters.push((r) => arr.some((v) => cmp(r[c], v) === 0)); return this; }
    ilike(c, pattern) {
      const re = new RegExp("^" + String(pattern).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".") + "$", "i");
      this.filters.push((r) => re.test(String(r[c])));
      return this;
    }
    order(col, opts = {}) { this.orders.push({ col, asc: opts?.ascending !== false }); return this; }
    range(a, b) { this.rangeFrom = a; this.rangeTo = b; return this; }
    limit(n) { this.limitN = n; return this; }
    single() { this.mode = "single"; return this; }
    maybeSingle() { this.mode = "maybe"; return this; }
    then(res, rej) {
      let out;
      try { out = run(this); } catch (e) { return Promise.reject(e).then(res, rej); }
      return Promise.resolve(out).then(res, rej);
    }
  }

  const client = {
    from(table) { return new Query(table); },
    rpc() { throw new Error("rpc is not allowed"); },
  };
  return { client, state, tables };
}

async function loadSupa() {
  assert.ok(existsSync(SUPA_TS), "src/lib/store/supabase.ts should exist");
  const mod = await import(pathToFileURL(SUPA_TS).href);
  assert.equal(typeof mod.createSupabaseStore, "function", "supabase.ts exports createSupabaseStore");
  return mod;
}

const clockAt = (iso) => {
  let t = new Date(iso).getTime();
  return { now: () => new Date(t), tick: (ms = 60_000) => { t += ms; } };
};

// ---------- contract suite against the fake client ----------
runStoreContract("supabase store (fake client)", async ({ now }) => {
  const { createSupabaseStore } = await loadSupa();
  return createSupabaseStore({ client: makeFake().client, now });
});

test("rows use the agreed tables and snake_case columns, mapped back to camelCase", async () => {
  const { createSupabaseStore } = await loadSupa();
  const f = makeFake();
  const c = clockAt("2026-03-10T12:00:00Z");
  const store = createSupabaseStore({ client: f.client, now: c.now });
  const s = await store.addSignup({ email: "  Mixed@Example.COM " });
  assert.equal(s.created, true);
  assert.equal(s.signup.email, "mixed@example.com");
  assert.equal(s.signup.createdAt, "2026-03-10T12:00:00.000Z");
  assert.equal(f.tables.waitlist_signups.length, 1);
  assert.equal(f.tables.waitlist_signups[0].email, "mixed@example.com");
  assert.equal(f.tables.waitlist_signups[0].created_at, "2026-03-10T12:00:00.000Z");

  const iv = await store.addInterview({ name: "Pat", email: "pat@example.com", role: "parent", ageRange: "6-9" });
  assert.equal(iv.status, "new");
  assert.equal(iv.ageRange, "6-9");
  assert.equal(iv.role, "parent");
  assert.equal(iv.createdAt, "2026-03-10T12:00:00.000Z");
  assert.equal(f.tables.interview_requests[0].age_range, "6-9");

  const ev = await store.addEvent({ type: "pageview", path: "/faq", visitorHash: "a".repeat(64) });
  assert.equal(ev.path, "/faq");
  assert.equal(f.tables.analytics_events[0].path, "/faq");
  assert.equal(f.tables.analytics_events[0].created_at, "2026-03-10T12:00:00.000Z");
});

test("unique violation 23505 on insert (race) resolves to the existing signup", async () => {
  const { createSupabaseStore } = await loadSupa();
  const f = makeFake();
  let raced = false;
  f.state.beforeInsert = (table, row, tables) => {
    if (table === "waitlist_signups" && !raced) {
      raced = true;
      tables.waitlist_signups.push({ id: "race-id", email: row.email, created_at: "2026-03-10T11:59:00.000Z" });
    }
  };
  const store = createSupabaseStore({ client: f.client, now: clockAt("2026-03-10T12:00:00Z").now });
  const r = await store.addSignup({ email: "Race@Example.com" });
  assert.equal(raced, true, "store attempted an insert");
  assert.equal(r.created, false);
  assert.equal(r.signup.id, "race-id");
  assert.equal(r.signup.email, "race@example.com");
  assert.equal(r.signup.createdAt, "2026-03-10T11:59:00.000Z");
  assert.equal(await store.countSignups(), 1);
});

test("supabase errors are surfaced as rejections, never as bogus data", async () => {
  const { createSupabaseStore } = await loadSupa();
  const f = makeFake();
  const store = createSupabaseStore({ client: f.client, now: clockAt("2026-03-10T12:00:00Z").now });
  const boom = () => { f.state.failNext = { code: "XX000", message: "boom" }; };
  boom(); await assert.rejects(store.countSignups());
  boom(); await assert.rejects(store.listSignups());
  boom(); await assert.rejects(store.addEvent({ type: "pageview", path: "/", visitorHash: "a".repeat(64) }));
  boom(); await assert.rejects(store.addSignup({ email: "x@example.com" }));
  boom(); await assert.rejects(store.eventSummary({ days: 7 }));
  boom(); await assert.rejects(store.updateInterviewStatus("some-id", "done"));
  f.state.failNext = null;
  boom();
  const err = await store.countEvents().then(() => null, (e) => e);
  assert.ok(err, "countEvents rejected");
  assert.ok(!String(err?.message ?? err).includes(KEY), "error never contains the service-role key");
});

test("empty tables and a null count give empty results, not crashes", async () => {
  const { createSupabaseStore } = await loadSupa();
  const f = makeFake();
  const store = createSupabaseStore({ client: f.client, now: clockAt("2026-03-10T12:00:00Z").now });
  assert.deepEqual(await store.listSignups(), { items: [], nextCursor: null });
  assert.deepEqual(await store.listInterviews(), { items: [], nextCursor: null });
  assert.equal(await store.countSignups(), 0);
  assert.equal(await store.countEvents(), 0);
  const sum = await store.eventSummary({ days: 3 });
  assert.equal(sum.total, 0);
  assert.equal(sum.byDay.length, 3);
  assert.ok(sum.byDay.every((d) => d.count === 0));
  assert.deepEqual(sum.byPath, []);
  f.state.nullCount = true;
  assert.equal(await store.countSignups(), 0);
  assert.equal(await store.countInterviews(), 0);
});

test("pagination: last page has null cursor, past-the-end and invalid cursors are safe", async () => {
  const { createSupabaseStore } = await loadSupa();
  const c = clockAt("2026-03-10T12:00:00Z");
  const store = createSupabaseStore({ client: makeFake().client, now: c.now });
  for (let i = 0; i < 4; i++) {
    await store.addSignup({ email: `e${i}@example.com` });
    c.tick();
  }
  const p1 = await store.listSignups({ limit: 2 });
  assert.equal(p1.items.length, 2);
  assert.equal(p1.items[0].email, "e3@example.com", "newest first");
  assert.notEqual(p1.nextCursor, null);
  const p2 = await store.listSignups({ limit: 2, cursor: p1.nextCursor });
  assert.equal(p2.items.length, 2);
  assert.equal(p2.nextCursor, null, "exact last page reports no next cursor");
  assert.deepEqual(await store.listSignups({ limit: 2, cursor: "99" }), { items: [], nextCursor: null });
  const bad = await store.listSignups({ limit: 2, cursor: "abc" });
  assert.deepEqual(bad.items.map((s) => s.id), p1.items.map((s) => s.id), "invalid cursor starts at the top");
});

test("updateInterviewStatus updates a known row and returns null for an unknown id", async () => {
  const { createSupabaseStore } = await loadSupa();
  const store = createSupabaseStore({ client: makeFake().client, now: clockAt("2026-03-10T12:00:00Z").now });
  const iv = await store.addInterview({ name: "Sam", email: "sam@example.com", role: "parent", ageRange: "6-9" });
  assert.equal(await store.updateInterviewStatus("no-such-id", "done"), null);
  const upd = await store.updateInterviewStatus(iv.id, "scheduled");
  assert.equal(upd?.id, iv.id);
  assert.equal(upd?.status, "scheduled");
  const list = await store.listInterviews();
  assert.equal(list.items[0].status, "scheduled");
  assert.equal(list.items[0].ageRange, "6-9");
});

test("default client is loaded lazily from the SDK with env.ts values and persistSession:false", async () => {
  const { createSupabaseStore } = await loadSupa();
  const f = makeFake();
  globalThis.__supaFakeClient = f.client;
  globalThis.__supaCreateCalls = [];
  try {
    const store = createSupabaseStore({ now: clockAt("2026-03-10T12:00:00Z").now });
    await store.addSignup({ email: "default@example.com" });
    assert.equal(await store.countSignups(), 1);
    const calls = globalThis.__supaCreateCalls;
    assert.ok(calls.length >= 1, "createClient was called");
    assert.equal(calls[0][0], URL_);
    assert.equal(calls[0][1], KEY);
    assert.equal(calls[0][2]?.auth?.persistSession, false);
    assert.equal(f.tables.waitlist_signups.length, 1);
  } finally {
    delete globalThis.__supaFakeClient;
  }
});

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

test("supabase.ts: server-only first, env via env.ts, builder only (rpc only for prune_analytics_events, no SQL), no static SDK import", () => {
  assert.ok(existsSync(SUPA_TS), "src/lib/store/supabase.ts should exist");
  const src = stripComments(readFileSync(SUPA_TS, "utf8"));
  const first = src.match(/^\s*import\b[^\n]*/m);
  assert.ok(first, "has imports");
  assert.match(first[0], /^\s*import\s+["']server-only["']/, "first import is server-only");
  assert.match(src, /from\s+["']\.\.\/env(?:\.ts)?["']/, "reads config via ../env");
  assert.doesNotMatch(src, /process\.env/, "no direct process.env access");
  for (const m of src.matchAll(/\.rpc\s*\([^,)]*/g)) {
    assert.match(m[0], /^\.rpc\s*\(\s*"prune_analytics_events"$/, "the only rpc is prune_analytics_events");
  }
  assert.doesNotMatch(src, /\.upsert\s*\(/, "no upsert");
  assert.doesNotMatch(src, /\b(SELECT\s+[\w*,\s]+\s+FROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/i, "no raw SQL");
  assert.doesNotMatch(src, /^\s*import\b[^;]*from\s*["']@supabase\/supabase-js["']/m, "no static (or type) import of the uninstalled SDK");
  assert.match(src, /["']@supabase\/supabase-js["']/, "SDK is referenced for the lazy runtime import");
  for (const line of src.split("\n")) {
    if (/console\./.test(line)) assert.doesNotMatch(line, /SERVICE_ROLE/, "never logs the service-role key");
  }
});

test("index.ts only imports ./supabase dynamically; no new runtime dependency", () => {
  const src = stripComments(readFileSync(INDEX_TS, "utf8"));
  assert.doesNotMatch(src, /^\s*import\b[^;]*["']\.\/supabase(?:\.ts)?["']/m, "no static import of ./supabase");
  assert.match(src, /import\(\s*["']\.\/supabase(?:\.ts)?["']\s*\)/, "dynamic import of ./supabase");
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.deepEqual(Object.keys(pkg.dependencies || {}).sort(), ["next", "postgres", "react", "react-dom"], "package.json dependencies unchanged");
});

// ---------- module graph: supabase.ts is never loaded unless active ----------
function runChild(envVars) {
  const cwd = mkdtempSync(join(tmpdir(), "store-supa-"));
  tmpDirs.push(cwd);
  const script = `
const m = await import(${JSON.stringify(pathToFileURL(INDEX_TS).href)});
const out = {};
out.status = m.storageStatus();
const [a, b] = await Promise.all([m.getStore(), m.getStore()]);
const c = await m.getStore();
out.same = a === b && b === c;
out.hasApi = typeof a.addSignup === "function" && typeof a.eventSummary === "function";
const seen = globalThis.__resolved;
out.envLoaded = seen.some((s) => /\\/src\\/lib\\/env\\.ts$/.test(s));
out.supabaseLoaded = seen.some((s) => s === "./supabase" || s === "./supabase.ts" || /\\/store\\/supabase\\.ts$/.test(s) || s === "@supabase/supabase-js");
process.stdout.write("RESULT" + JSON.stringify(out));
`;
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", "--import", HOOK_URL, "--input-type=module", "-e", script],
    { cwd, env: { PATH: process.env.PATH ?? "", ...envVars }, encoding: "utf8", timeout: 60_000 }
  );
  assert.equal(r.status, 0, `child failed: ${r.stderr}`);
  const idx = r.stdout.indexOf("RESULT");
  assert.ok(idx >= 0, `no result: ${r.stdout} ${r.stderr}`);
  return JSON.parse(r.stdout.slice(idx + 6));
}

const SUPA_ENV = { SUPABASE_URL: URL_, SUPABASE_SERVICE_ROLE_KEY: KEY };

for (const [label, envVars, driver] of [
  ["no env at all", {}, "file"],
  ["STORAGE_DRIVER=memory", { STORAGE_DRIVER: "memory" }, "memory"],
  ["STORAGE_DRIVER=file with Supabase env set", { STORAGE_DRIVER: "file", ...SUPA_ENV }, "file"],
  ["STORAGE_DRIVER=memory with Supabase env set", { STORAGE_DRIVER: "memory", ...SUPA_ENV }, "memory"],
]) {
  test(`index: supabase.ts is never resolved when inactive (${label})`, () => {
    assert.ok(existsSync(SUPA_TS), "src/lib/store/supabase.ts should exist");
    const out = runChild(envVars);
    assert.equal(out.envLoaded, true, "env.ts was loaded by index.ts");
    assert.equal(out.status.driver, driver);
    assert.equal(out.hasApi, true);
    assert.equal(out.same, true, "getStore() memoizes, even for concurrent first calls");
    assert.equal(out.supabaseLoaded, false, "supabase.ts / @supabase/supabase-js must not enter the module graph");
  });
}

test("index: STORAGE_DRIVER=supabase with Supabase env loads the supabase driver lazily", () => {
  const out = runChild({ STORAGE_DRIVER: "supabase", ...SUPA_ENV });
  assert.deepEqual(out.status, { driver: "supabase", persistent: true });
  assert.equal(out.supabaseLoaded, true, "supabase.ts was dynamically imported");
  assert.equal(out.hasApi, true);
  assert.equal(out.same, true, "concurrent getStore() calls share one supabase store");
});
