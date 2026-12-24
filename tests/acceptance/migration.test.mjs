import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MIGRATION = join(ROOT, 'db/migrations/0001_init.sql');
const SUPA_INIT = join(ROOT, 'supabase/migrations/20261209000000_init.sql');
const SUPA_RLS = join(ROOT, 'supabase/migrations/20261209000001_supabase_rls.sql');
const SUPA_CAPS = join(ROOT, 'supabase/migrations/20261223000000_daily_caps.sql');
const DOC = join(ROOT, 'docs/DATABASE.md');
const TABLES = ['waitlist_signups', 'interview_requests', 'analytics_events', 'rate_limits', 'daily_caps'];
const Q = String.raw`(?:"?public"?\.)?"?`;

function raw(file = MIGRATION) {
  assert.ok(existsSync(file), `${file} exists`);
  return readFileSync(file, 'utf8');
}

function stripComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
}

// Lowercased, comment-free, whitespace-collapsed SQL.
function sql(file = MIGRATION) {
  return stripComments(raw(file)).toLowerCase().replace(/\s+/g, ' ');
}

// Supabase hardening: the RLS file for the original objects plus the daily_caps migration.
function supaHardening() {
  return `${sql(SUPA_RLS)} ${sql(SUPA_CAPS)}`;
}

// Tables come from the Supabase migrations, not the plain db file.
function supaTables() {
  return [...createdTables(sql(SUPA_INIT)), ...createdTables(sql(SUPA_CAPS))];
}

function withoutBodies(s) {
  return s.replace(/\$([a-z_]*)\$[\s\S]*?\$\1\$/g, ' $body$ ');
}

function statements(s) {
  return withoutBodies(s).split(';').map((x) => x.trim()).filter(Boolean);
}

function createdTables(s) {
  const re = new RegExp(String.raw`create\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?` + Q + String.raw`([a-z_][a-z0-9_]*)"?`, 'g');
  return [...s.matchAll(re)].map((m) => m[1]);
}

function createdFunctions(s) {
  const re = new RegExp(String.raw`create\s+(?:or\s+replace\s+)?function\s+` + Q + String.raw`([a-z_][a-z0-9_]*)"?\s*\(`, 'g');
  return [...s.matchAll(re)].map((m) => m[1]);
}

function tableBody(s, t) {
  const re = new RegExp(String.raw`create\s+table\s+(?:if\s+not\s+exists\s+)?` + Q + t + String.raw`"?\s*\(`);
  const m = re.exec(s);
  assert.ok(m, `create table ${t} found`);
  const start = m.index + m[0].length;
  const end = s.indexOf(';', start);
  return s.slice(start, end === -1 ? undefined : end);
}

function grantees(stmt, word) {
  const m = new RegExp(String.raw`\s${word}\s+(.*)$`).exec(stmt);
  if (!m) return [];
  return m[1].split(',').map((g) => g.trim().replace(/"/g, '').split(/\s+/)[0]);
}

function createFnStatement(s, name) {
  const re = new RegExp(String.raw`create\s+(?:or\s+replace\s+)?function\s+` + Q + name + String.raw`"?\s*\(`);
  const st = statements(s).find((x) => re.test(x));
  assert.ok(st, `create function ${name} found`);
  return st;
}

function splitCols(list) {
  return list.split(',').map((p) => p.trim().replace(/"/g, '').split(/\s+/));
}

test('migration creates the five tables', () => {
  const s = sql();
  const tables = createdTables(s);
  for (const t of TABLES) assert.ok(tables.includes(t), `creates table ${t}`);
});

test('every created table enables AND forces row level security', () => {
  const s = supaHardening();
  const tables = supaTables();
  assert.ok(tables.length >= 5, 'at least five tables');
  for (const t of tables) {
    const base = String.raw`alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?` + Q + t + String.raw`"?\s+`;
    assert.match(s, new RegExp(base + String.raw`enable\s+row\s+level\s+security`), `${t}: enable row level security`);
    assert.match(s, new RegExp(base + String.raw`force\s+row\s+level\s+security`), `${t}: force row level security`);
  }
});

test('no policies and no grants to anon, authenticated or public', () => {
  const s = supaHardening();
  assert.doesNotMatch(s, /create\s+policy/, 'no policies at all (deny-all)');
  for (const st of statements(s)) {
    if (!/^grant\b/.test(st)) continue;
    for (const g of grantees(st, 'to')) {
      assert.ok(!['anon', 'authenticated', 'public'].includes(g), `must not grant to ${g}: ${st}`);
    }
  }
});

test('every function revokes execute from public, anon and authenticated and grants service_role', () => {
  const fns = createdFunctions(sql(SUPA_INIT));
  assert.ok(fns.includes('rate_limit_hit'), 'defines rate_limit_hit');
  const stmts = statements(sql(SUPA_RLS));
  for (const fn of fns) {
    const revoked = new Set();
    for (const st of stmts) {
      if (!/^revoke\b/.test(st)) continue;
      if (!(st.includes(fn) || /all\s+functions\s+in\s+schema\s+public/.test(st))) continue;
      for (const g of grantees(st, 'from')) revoked.add(g);
    }
    for (const g of ['public', 'anon', 'authenticated']) assert.ok(revoked.has(g), `${fn}: revoke from ${g}`);
    const granted = stmts.some((st) => /^grant\s+(execute|all)\b/.test(st) && st.includes(fn) && grantees(st, 'to').includes('service_role'));
    assert.ok(granted, `${fn}: grant execute to service_role`);
  }
});

test('rate_limit_hit matches the SupabaseRateLimitStore RPC contract', () => {
  const s = sql();
  const st = createFnStatement(s, 'rate_limit_hit');
  const params = /rate_limit_hit"?\s*\(([^)]*)\)/.exec(st);
  assert.ok(params, 'parameter list');
  const cols = splitCols(params[1]);
  const types = Object.fromEntries(cols.map(([n, t]) => [n, t]));
  assert.deepEqual(cols.map((c) => c[0]), ['p_key', 'p_limit', 'p_window_ms', 'p_now_ms']);
  assert.equal(types.p_key, 'text');
  assert.match(types.p_limit, /^(int|integer|int4)$/);
  assert.match(types.p_window_ms, /^(bigint|int8)$/);
  assert.match(types.p_now_ms, /^(bigint|int8)$/);

  const src = readFileSync(join(ROOT, 'src/lib/rate-limit.ts'), 'utf8');
  const call = /rpc\(\s*"rate_limit_hit"\s*,\s*\{([\s\S]*?)\}/.exec(src);
  assert.ok(call, 'rate-limit.ts calls rate_limit_hit');
  const keys = [...call[1].matchAll(/(p_\w+)\s*:/g)].map((m) => m[1]).sort();
  assert.deepEqual(cols.map((c) => c[0]).sort(), keys, 'SQL params equal the RPC args in rate-limit.ts');

  const ret = /returns\s+table\s*\(([^)]*)\)/.exec(st);
  assert.ok(ret, 'returns table(...)');
  const out = Object.fromEntries(splitCols(ret[1]).map(([n, t]) => [n, t]));
  assert.equal(out.allowed, 'boolean');
  assert.match(out.count ?? '', /^(int|integer|int4|bigint|int8)$/);
  assert.match(out.retry_after_ms ?? '', /^(bigint|int8)$/);
  const alter = statements(sql(SUPA_RLS)).find((x) => /^alter\s+function\s+(?:public\.)?rate_limit_hit\b/.test(x));
  assert.ok(alter, 'RLS file alters rate_limit_hit');
  assert.match(alter, /security\s+definer/);
  assert.match(alter, /set\s+search_path\s*(?:=|to)\s*'?"?public\b/);

  const body = /rate_limit_hit[\s\S]*?\$([a-z_]*)\$([\s\S]*?)\$\1\$/.exec(s);
  assert.ok(body, 'dollar-quoted body');
  assert.match(body[2], /insert\s+into[\s\S]*on\s+conflict[\s\S]*do\s+update/, 'atomic upsert');
  assert.match(body[2], /p_limit\s*(<=\s*0|<\s*1)/, 'handles p_limit <= 0');
  assert.match(body[2], /p_window_ms\s*(<=\s*0|<\s*1)/, 'handles p_window_ms <= 0');
});

test('rate_limits has a unique key, window_start and a non-negative count', () => {
  const b = tableBody(sql(), 'rate_limits');
  assert.match(b, /"?key"?\s+text[^,]*(primary\s+key|unique)|(primary\s+key|unique)\s*\(\s*"?key"?\s*\)/);
  assert.match(b, /window_start\s+timestamptz/);
  assert.match(b, /check\s*\(\s*"?count"?\s*>=\s*0/);
});

test('citext is created before use and waitlist email is unique citext', () => {
  const s = sql();
  const ext = /create\s+extension\s+(?:if\s+not\s+exists\s+)?"?citext"?/.exec(s);
  assert.ok(ext, 'create extension citext');
  const tbl = /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?public"?\.)?"?waitlist_signups/.exec(s);
  assert.ok(tbl && ext.index < tbl.index, 'citext extension before waitlist_signups');
  const b = tableBody(s, 'waitlist_signups');
  assert.match(b, /\bemail\s+(?:"?extensions"?\.)?citext\b[^,]*\bunique\b|unique\s*\(\s*"?email"?\s*\)/);
  assert.match(b, /254/);
});

test('constraints mirror the enums and length caps', () => {
  const s = sql();
  for (const t of ['waitlist_signups', 'interview_requests', 'analytics_events']) {
    const b = tableBody(s, t);
    assert.match(b, /\bid\s+uuid\b[^,]*primary\s+key/, `${t}: id uuid primary key`);
    assert.match(b, /created_at\s+timestamptz\b[^,]*default\s+(now\(\)|current_timestamp)/, `${t}: created_at default now()`);
  }
  const iv = tableBody(s, 'interview_requests');
  for (const col of ['name', 'email', 'role', 'age_range', 'status']) assert.match(iv, new RegExp(String.raw`\b${col}\b`), `interview column ${col}`);
  assert.match(iv, /\b80\b/, 'name cap 80');
  assert.match(iv, /\b254\b/, 'email cap 254');
  for (const v of ['parent', 'teen', 'adult']) assert.ok(iv.includes(`'${v}'`), `role ${v}`);
  for (const v of ['new', 'contacted', 'scheduled', 'done', 'declined']) assert.ok(iv.includes(`'${v}'`), `status ${v}`);
  assert.match(iv, /status\s+text\b[^,]*default\s+'new'/, "status default 'new'");
  for (const v of ['under 12', 'under-12', '12-14', '15-17', '18-25', 'over 25', 'over-25']) {
    assert.ok(iv.includes(`'${v}'`), `age_range ${v}`);
  }
  const ev = tableBody(s, 'analytics_events');
  assert.match(ev, /\bpath\b/);
  assert.match(ev, /\b512\b/, 'path cap 512');
  for (const v of ['page_view', 'cta_click']) assert.ok(ev.includes(`'${v}'`), `event ${v}`);
});

test('retention: 13 months documented, pg_cron statement only in a comment', () => {
  const r = raw(SUPA_INIT).toLowerCase();
  assert.match(r, /13\s+months?/);
  assert.match(r, /cron\.schedule/);
  assert.doesNotMatch(sql(SUPA_INIT), /cron\.schedule/, 'pg_cron statement must be commented out');
});

test('docs/DATABASE.md explains apply, deny-all RLS, key rotation and the RPC contract', () => {
  assert.ok(existsSync(DOC), 'docs/DATABASE.md exists');
  const d = readFileSync(DOC, 'utf8');
  const l = d.toLowerCase();
  assert.ok(l.includes('supabase db push'), 'how to apply');
  assert.ok(l.includes('anon'), 'mentions anon');
  assert.match(l, /service[_ ]role/, 'mentions the service role');
  assert.match(l, /row level security|\brls\b/, 'explains RLS');
  assert.match(l, /rotat/, 'explains key rotation');
  assert.ok(d.includes('p_window_ms'), 'documents the RPC contract');
  assert.doesNotMatch(d, /eyJ[A-Za-z0-9_-]{10,}/, 'no keys or JWTs');
});
