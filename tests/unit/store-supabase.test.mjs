import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { runStoreContract } from "./store-contract.mjs";

process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-service-role-key";

const SUPA_STUB_SRC = `
export function createClient(...args) {
  (globalThis.__supaCreateCalls ??= []).push(args);
  return globalThis.__supaFakeClient ?? { from() { throw new Error("no fake client"); } };
}
export default { createClient };
`;
const SUPA_STUB_URL = "data:text/javascript," + encodeURIComponent(SUPA_STUB_SRC);

const HOOK_SRC = `
import { registerHooks } from "node:module";
const SUPA = ${JSON.stringify(SUPA_STUB_URL)};
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if (specifier === "@supabase/supabase-js") return { url: SUPA, shortCircuit: true };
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

// Fake supabase-js client with PostgREST builder semantics (copied from the acceptance test).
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
            return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" }, count: null };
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
    select(...args) {
      const opts = args[1] ?? {};
      if (this.op === "select") {
        this.count = opts?.count ?? null;
        this.head = !!opts?.head;
      } else this.returning = true;
      return this;
    }
    insert(rows) { this.op = "insert"; this.payload = Array.isArray(rows) ? rows : [rows]; return this; }
    update(patch) { this.op = "update"; this.payload = { ...patch }; return this; }
    eq(c, v) { this.filters.push((r) => cmp(r[c], v) === 0); return this; }
    gte(c, v) { this.filters.push((r) => cmp(r[c], v) >= 0); return this; }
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

const { createSupabaseStore } = await import(pathToFileURL(join(process.cwd(), "src/lib/store/supabase.ts")).href);

runStoreContract("supabase store", async ({ now }) => createSupabaseStore({ client: makeFake().client, now }));

test("supabase store: duplicate insert race (23505) returns the existing row", async () => {
  const f = makeFake();
  f.state.beforeInsert = (table, row, tables) => {
    if (table === "waitlist_signups") tables.waitlist_signups.push({ id: "raced", email: row.email, created_at: "2026-01-01T00:00:00.000Z" });
  };
  const store = createSupabaseStore({ client: f.client });
  const r = await store.addSignup({ email: "x@example.com" });
  assert.equal(r.created, false);
  assert.equal(r.signup.id, "raced");
});

test("supabase store: errors reject with the op name", async () => {
  const f = makeFake();
  const store = createSupabaseStore({ client: f.client });
  f.state.failNext = { code: "XX000", message: "boom" };
  await assert.rejects(store.countSignups(), /supabase count signups failed: XX000 boom/);
});

test("supabase store: default client is created lazily from env", async () => {
  const f = makeFake();
  globalThis.__supaFakeClient = f.client;
  globalThis.__supaCreateCalls = [];
  try {
    const store = createSupabaseStore();
    assert.equal(globalThis.__supaCreateCalls.length, 0, "no client at creation");
    await store.countEvents();
    await store.countSignups();
    assert.equal(globalThis.__supaCreateCalls.length, 1, "client is memoized");
    assert.equal(globalThis.__supaCreateCalls[0][2].auth.persistSession, false);
  } finally {
    delete globalThis.__supaFakeClient;
  }
});
