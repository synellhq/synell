import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const SUPA_TS = join(root, "src/lib/store/supabase.ts");
const MIGRATION = join(root, "supabase/migrations/20261220000000_event_rollups.sql");

for (const k of [
  "STORAGE_DRIVER", "ADMIN_PASSWORD_HASH", "ADMIN_SESSION_SECRET", "RESEND_API_KEY", "EMAIL_FROM",
  "SITE_URL", "TRUST_PROXY", "EMAIL_DAILY_CAP", "SIGNUP_DAILY_CAP", "EVENTS_DAILY_CAP",
]) delete process.env[k];
process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-service-role-key-0123456789";

const HOOK_SRC = `
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
      for (const s of [specifier + ".ts", specifier + "/index.ts"]) {
        try { return nextResolve(s, context); } catch {}
      }
    }
    return nextResolve(specifier, context);
  },
});
`;
await import("data:text/javascript," + encodeURIComponent(HOOK_SRC));

const DAY = 86_400_000;
const NOW = Date.parse("2026-06-30T12:00:00Z");
const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
const OLD = "c".repeat(64);
const KEEP = "d".repeat(64);
const MAX_ROWS = 1000; // PostgREST default max-rows per response

// ---------- fake supabase-js client with a 1000-row response cap and an rpc that mimics the SQL prune ----------
function makeFake() {
  const tables = { waitlist_signups: [], interview_requests: [], analytics_events: [], analytics_rollups: [] };
  const state = { rpcCalls: [], rpcResult: null, failTable: null };
  let seq = 0;
  const val = (v) => (v instanceof Date ? v.toISOString() : v);
  const asDate = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(v) : NaN);
  const cmp = (a, b) => {
    const x = val(a);
    const y = val(b);
    const dx = asDate(x);
    const dy = asDate(y);
    if (!Number.isNaN(dx) && !Number.isNaN(dy)) return dx < dy ? -1 : dx > dy ? 1 : 0;
    if (typeof x === "number" && typeof y === "number") return x - y;
    const sx = String(x);
    const sy = String(y);
    return sx < sy ? -1 : sx > sy ? 1 : 0;
  };

  function run(q) {
    if (state.failTable && state.failTable === q.table) return { data: null, error: { code: "XX000", message: "boom" }, count: null };
    const rows = tables[q.table];
    if (!rows) return { data: null, error: { code: "42P01", message: `relation "${q.table}" does not exist` }, count: null };
    if (q.op === "insert") {
      const out = q.payload.map((r) => ({ id: `gen-${++seq}`, ...r }));
      rows.push(...out);
      if (!q.returning) return { data: null, error: null, count: null };
      if (q.mode === "single") return { data: out.length === 1 ? { ...out[0] } : null, error: null, count: null };
      return { data: out.map((r) => ({ ...r })), error: null, count: null };
    }
    const matched = rows.map((r, i) => ({ r, i })).filter(({ r }) => q.filters.every((f) => f(r)));
    matched.sort((a, b) => {
      for (const o of q.orders) {
        const c = cmp(a.r[o.col], b.r[o.col]);
        if (c) return o.asc ? c : -c;
      }
      return a.i - b.i;
    });
    let list = matched.map((x) => ({ ...x.r }));
    const total = list.length;
    if (q.rangeFrom !== null) list = list.slice(q.rangeFrom, q.rangeTo + 1);
    if (q.limitN !== null) list = list.slice(0, q.limitN);
    list = list.slice(0, MAX_ROWS);
    const count = q.count === "exact" ? total : null;
    if (q.head) return { data: null, error: null, count };
    if (q.mode === "single") return { data: list.length === 1 ? list[0] : null, error: list.length === 1 ? null : { code: "PGRST116" }, count };
    if (q.mode === "maybe") return { data: list[0] ?? null, error: null, count };
    return { data: list, error: null, count };
  }

  class Query {
    constructor(table) {
      Object.assign(this, { table, op: "select", payload: null, filters: [], orders: [], rangeFrom: null, rangeTo: null, limitN: null, mode: null, returning: false, count: null, head: false });
    }
    select(_c = "*", opts = {}) {
      if (this.op === "select") { this.count = opts?.count ?? null; this.head = !!opts?.head; } else this.returning = true;
      return this;
    }
    insert(rows) { this.op = "insert"; this.payload = Array.isArray(rows) ? rows : [rows]; return this; }
    eq(c, v) { this.filters.push((r) => cmp(r[c], v) === 0); return this; }
    gt(c, v) { this.filters.push((r) => cmp(r[c], v) > 0); return this; }
    gte(c, v) { this.filters.push((r) => cmp(r[c], v) >= 0); return this; }
    lt(c, v) { this.filters.push((r) => cmp(r[c], v) < 0); return this; }
    lte(c, v) { this.filters.push((r) => cmp(r[c], v) <= 0); return this; }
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

  // Mirrors prune_analytics_events: strict created_at < cutoff, UTC day, coalesce(label, ''), add to existing rollups.
  function simulatePrune(args) {
    const cut = Date.parse(args.p_cutoff);
    const kept = [];
    let pruned = 0;
    for (const e of tables.analytics_events) {
      if (!(Date.parse(e.created_at) < cut)) { kept.push(e); continue; }
      pruned++;
      const key = { day: dayOf(Date.parse(e.created_at)), name: e.name, path: e.path, label: e.label ?? "" };
      const row = tables.analytics_rollups.find((r) => r.day === key.day && r.name === key.name && r.path === key.path && r.label === key.label);
      if (row) row.count += 1;
      else tables.analytics_rollups.push({ ...key, count: 1 });
    }
    tables.analytics_events = kept;
    return { data: pruned, error: null };
  }

  const client = {
    from(table) { return new Query(table); },
    rpc(fn, args) {
      state.rpcCalls.push([fn, args]);
      if (state.rpcResult) return Promise.resolve(state.rpcResult(fn, args));
      if (fn !== "prune_analytics_events") return Promise.resolve({ data: null, error: { code: "PGRST202", message: "no such function" } });
      return Promise.resolve(simulatePrune(args));
    },
  };
  return { client, state, tables };
}

let idSeq = 0;
function ev(name, path, label, hash, atMs) {
  return { id: `ev-${++idSeq}`, name, path, label, visitor_hash: hash, created_at: new Date(atMs).toISOString() };
}

async function makeStore(f) {
  assert.ok(existsSync(SUPA_TS), "src/lib/store/supabase.ts should exist");
  const { createSupabaseStore } = await import(pathToFileURL(SUPA_TS).href);
  return createSupabaseStore({ client: f.client, now: () => new Date(NOW) });
}

// ---------- driver: pruneEvents ----------
test("pruneEvents calls prune_analytics_events with the ISO cutoff and returns {pruned}", async () => {
  const f = makeFake();
  f.tables.analytics_events.push(
    ev("pageview", "/", null, OLD, NOW - 61 * DAY),
    ev("cta_click", "/", "hero", OLD, NOW - 61 * DAY),
    ev("waitlist_submitted", "/about", null, OLD, NOW - 61 * DAY),
    ev("pageview", "/sources", null, KEEP, NOW - 60 * DAY),
  );
  const store = await makeStore(f);
  const cutoff = new Date(NOW - 60 * DAY);
  const res = await store.pruneEvents(cutoff);
  assert.equal(f.state.rpcCalls.length, 1, "exactly one rpc call");
  assert.deepEqual(f.state.rpcCalls[0], ["prune_analytics_events", { p_cutoff: cutoff.toISOString() }]);
  assert.deepEqual(res, { pruned: 3 });
  assert.deepEqual(f.tables.analytics_events.map((e) => e.path), ["/sources"], "event exactly at the cutoff is kept");
  assert.deepEqual(await store.pruneEvents(cutoff), { pruned: 0 }, "second prune is a no-op");
});

test("pruneEvents surfaces rpc errors and bad data as rejections", async () => {
  const f = makeFake();
  f.tables.analytics_events.push(ev("pageview", "/", null, OLD, NOW - 61 * DAY));
  const store = await makeStore(f);
  f.state.rpcResult = () => ({ data: null, error: { code: "XX000", message: "boom" } });
  await assert.rejects(store.pruneEvents(new Date(NOW - 60 * DAY)), "rpc error rejects");
  assert.equal(f.tables.analytics_events.length, 1, "no driver-side delete fallback");
  f.state.rpcResult = () => ({ data: null, error: null });
  await assert.rejects(store.pruneEvents(new Date(NOW - 60 * DAY)), "null count rejects instead of reporting a bogus number");
  f.state.rpcResult = () => ({ data: 0, error: null });
  assert.deepEqual(await store.pruneEvents(new Date(NOW - 60 * DAY)), { pruned: 0 });
});

// ---------- driver: rollup-aware eventSummary ----------
test("eventSummary adds analytics_rollups to every count except uniqueVisitors", async () => {
  const f = makeFake();
  const firstDay = dayOf(NOW - 89 * DAY);
  const outside = dayOf(NOW - 90 * DAY);
  const shared = "2026-05-01";
  f.tables.analytics_events.push(
    ev("pageview", "/", null, OLD, Date.parse("2026-05-01T10:00:00Z")),
    ev("cta_click", "/", "hero", OLD, Date.parse("2026-05-01T11:00:00Z")),
  );
  f.tables.analytics_rollups.push(
    { day: shared, name: "pageview", path: "/", label: "", count: 5 },
    { day: firstDay, name: "cta_click", path: "/about", label: "", count: 2 },
    { day: firstDay, name: "cta_click", path: "/about", label: "hero", count: 3 },
    { day: firstDay, name: "waitlist_submitted", path: "/about", label: "", count: 4 },
    { day: firstDay, name: "interactive_completed", path: "/", label: "", count: 1 },
    { day: outside, name: "pageview", path: "/", label: "", count: 100 },
  );
  const store = await makeStore(f);
  const sum = await store.eventSummary({ days: 90 });
  assert.equal(sum.total, 17, "2 raw + 15 rolled up inside the window; rollups before windowStart ignored");
  assert.equal(sum.byDay.length, 90);
  assert.equal(sum.byDay[0].day, firstDay);
  assert.equal(sum.byDay[0].count, 10, "rollups on the windowStart day count");
  assert.equal(sum.byDay.find((d) => d.day === shared)?.count, 7, "same day: raw + rollup, counted once each");
  assert.deepEqual(sum.byPath, [{ path: "/about", count: 9 }, { path: "/", count: 8 }]);
  assert.deepEqual(sum.ctaClicks, [{ label: "hero", count: 4 }, { label: "(none)", count: 2 }], "'' label maps to (none)");
  assert.equal(sum.waitlistSubmitted, 4);
  assert.equal(sum.interactiveCompleted, 1);
  assert.equal(sum.uniqueVisitors, 1, "uniqueVisitors is raw-only");
});

test("prune then summary: totals unchanged, nothing double-counted, second prune changes nothing", async () => {
  const f = makeFake();
  f.tables.analytics_events.push(
    ev("pageview", "/", null, OLD, NOW - 61 * DAY),
    ev("cta_click", "/", "hero", OLD, NOW - 61 * DAY),
    ev("cta_click", "/", null, OLD, NOW - 61 * DAY),
    ev("waitlist_submitted", "/about", null, OLD, NOW - 61 * DAY),
    ev("pageview", "/sources", null, KEEP, NOW - 60 * DAY),
    ev("pageview", "/", null, KEEP, NOW - 1 * DAY),
  );
  const store = await makeStore(f);
  const before = await store.eventSummary({ days: 90 });
  assert.equal(before.total, 6);
  assert.deepEqual(await store.pruneEvents(new Date(NOW - 60 * DAY)), { pruned: 4 });
  const after1 = await store.eventSummary({ days: 90 });
  assert.equal(after1.total, before.total);
  assert.deepEqual(after1.byDay, before.byDay);
  assert.deepEqual(after1.byPath, before.byPath);
  assert.deepEqual(after1.ctaClicks, before.ctaClicks);
  assert.equal(after1.waitlistSubmitted, 1);
  assert.equal(after1.uniqueVisitors, 1);
  assert.deepEqual(await store.pruneEvents(new Date(NOW - 60 * DAY)), { pruned: 0 });
  assert.deepEqual(await store.eventSummary({ days: 90 }), after1);
});

test("eventSummary pages past the 1000-row response cap for raw events and rollups", async () => {
  const f = makeFake();
  for (let i = 0; i < 1500; i++) f.tables.analytics_events.push(ev("pageview", "/", null, KEEP, NOW - (i % 30) * DAY - 1000));
  for (let i = 0; i < 1200; i++) f.tables.analytics_rollups.push({ day: dayOf(NOW - 70 * DAY), name: "pageview", path: `/p${i}`, label: "", count: 1 });
  const store = await makeStore(f);
  const sum = await store.eventSummary({ days: 90 });
  assert.equal(sum.total, 2700, "no silent truncation at 1000 rows");
  assert.equal(sum.byDay.find((d) => d.day === dayOf(NOW - 70 * DAY))?.count, 1200);
  assert.deepEqual(sum.byPath[0], { path: "/", count: 1500 });
  assert.equal(sum.byPath.length, 1201);
});

test("eventSummary rejects when the rollup read fails", async () => {
  const f = makeFake();
  const store = await makeStore(f);
  f.state.failTable = "analytics_rollups";
  await assert.rejects(store.eventSummary({ days: 7 }));
});

// ---------- migration ----------
function norm() {
  assert.ok(existsSync(MIGRATION), "supabase/migrations/20261220000000_event_rollups.sql exists");
  return readFileSync(MIGRATION, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .toLowerCase()
    .replace(/"/g, "")
    .replace(/\s+/g, " ");
}
const statements = (s) => s.replace(/\$([a-z_]*)\$[\s\S]*?\$\1\$/g, " $body$ ").split(";").map((x) => x.trim()).filter(Boolean);
const roles = (stmt, word) => {
  const m = new RegExp(String.raw`\s${word}\s+(.*)$`).exec(stmt);
  return m ? m[1].split(",").map((g) => g.trim().split(/\s+/)[0]) : [];
};

test("migration creates only analytics_rollups with the agreed columns, key and checks", () => {
  const s = norm();
  const created = [...s.matchAll(/create\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([a-z_][a-z0-9_]*)/g)].map((m) => m[1]);
  assert.deepEqual(created, ["analytics_rollups"]);
  const start = s.search(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?analytics_rollups\s*\(/);
  const body = s.slice(start, s.indexOf(";", start));
  assert.match(body, /\bday date\b/);
  assert.match(body, /\bname text\b/);
  assert.match(body, /\bpath text\b/);
  assert.match(body, /\blabel text\b[^,]*not null/);
  assert.match(body, /\blabel text\b[^,]*default ''/);
  assert.match(body, /\bcount (bigint|integer|int|int8|int4)\b/);
  assert.match(body, /check\s*\(\s*count\s*>=\s*0\s*\)/);
  assert.match(body, /primary key\s*\(\s*day\s*,\s*name\s*,\s*path\s*,\s*label\s*\)/);
  const list = /name\s+in\s*\(([^)]*)\)/.exec(body);
  assert.ok(list, "name check on the rollup table");
  assert.deepEqual([...list[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort(), ["cta_click", "interactive_completed", "interview_submitted", "pageview", "sources_opened", "waitlist_submitted"]);
  assert.doesNotMatch(s, /visitor_hash|\bhash\b/, "no visitor hash anywhere in the rollup migration");
});

test("analytics_rollups: RLS enabled and forced, table access revoked, no policies or public grants", () => {
  const s = norm();
  assert.match(s, /alter table (?:only )?(?:public\.)?analytics_rollups enable row level security/);
  assert.match(s, /alter table (?:only )?(?:public\.)?analytics_rollups force row level security/);
  assert.doesNotMatch(s, /create\s+policy/);
  const stmts = statements(s);
  const revoked = stmts.filter((x) => /^revoke\b/.test(x) && /on (?:table )?(?:public\.)?analytics_rollups\b/.test(x)).flatMap((x) => roles(x, "from"));
  for (const g of ["public", "anon", "authenticated"]) assert.ok(revoked.includes(g), `table revoke from ${g}`);
  for (const st of stmts.filter((x) => /^grant\b/.test(x))) {
    for (const g of roles(st, "to")) assert.ok(!["anon", "authenticated", "public"].includes(g), st);
  }
});

test("prune_analytics_events rolls up and deletes in one function, strict < cutoff, UTC day, no batching limit", () => {
  const s = norm();
  assert.match(s, /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?prune_analytics_events\s*\(\s*p_cutoff\s+timestamptz\s*\)/);
  const head = /prune_analytics_events\s*\([^)]*\)\s*returns\s+(\w+)/.exec(s);
  assert.ok(head, "returns clause");
  assert.match(head[1], /^(bigint|integer|int|int8|int4)$/);
  assert.match(s, /prune_analytics_events[\s\S]*security definer/);
  assert.match(s, /set search_path\s*(?:=|to)\s*'?public\b/);
  const m = /prune_analytics_events[\s\S]*?\$([a-z_]*)\$([\s\S]*?)\$\1\$/.exec(s);
  assert.ok(m, "dollar-quoted body");
  const b = m[2];
  assert.match(b, /delete from (?:public\.)?analytics_events\b/);
  assert.match(b, /created_at\s*<\s*p_cutoff/);
  assert.doesNotMatch(b, /created_at\s*<=\s*p_cutoff/);
  assert.match(b, /insert into (?:public\.)?analytics_rollups\b/);
  assert.match(b, /on conflict\s*\(\s*day\s*,\s*name\s*,\s*path\s*,\s*label\s*\)\s*do update/);
  assert.match(b, /count\s*\+\s*excluded\.count|excluded\.count\s*\+\s*[a-z_.]*count/, "adds to an existing rollup row");
  assert.match(b, /coalesce\s*\(\s*(?:[a-z_]+\.)?label\s*,\s*''\s*\)/);
  assert.match(b, /at time zone 'utc'/);
  assert.doesNotMatch(b, /\blimit\b/, "no batch limit: every old row is rolled up");
});

test("prune_analytics_events execute is revoked from public, anon, authenticated and granted to service_role", () => {
  const stmts = statements(norm());
  const revoked = stmts.filter((x) => /^revoke\b/.test(x) && x.includes("prune_analytics_events")).flatMap((x) => roles(x, "from"));
  for (const g of ["public", "anon", "authenticated"]) assert.ok(revoked.includes(g), `function revoke from ${g}`);
  assert.ok(stmts.some((x) => /^grant\s+(execute|all)\b/.test(x) && x.includes("prune_analytics_events") && roles(x, "to").includes("service_role")), "grant execute to service_role");
});
