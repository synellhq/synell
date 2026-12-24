import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SQL_PATH = new URL('../../db/migrations/0001_init.sql', import.meta.url);
const SUPA_INIT_PATH = new URL('../../supabase/migrations/20261209000000_init.sql', import.meta.url);
const SUPA_RLS_PATH = new URL('../../supabase/migrations/20261209000001_supabase_rls.sql', import.meta.url);
const SUPA_CAPS_PATH = new URL('../../supabase/migrations/20261223000000_daily_caps.sql', import.meta.url);
const RL_PATH = new URL('../../src/lib/rate-limit.ts', import.meta.url);
const Q = String.raw`(?:"?public"?\.)?"?`;

function sql(path = SQL_PATH) {
  return readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function statements(s) {
  return s
    .replace(/\$([a-z_]*)\$[\s\S]*?\$\1\$/g, ' $body$ ')
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean);
}

function names(s, kind) {
  const re = new RegExp(String.raw`create\s+(?:or\s+replace\s+)?${kind}\s+(?:if\s+not\s+exists\s+)?` + Q + String.raw`([a-z_][a-z0-9_]*)`, 'g');
  return [...s.matchAll(re)].map((m) => m[1]);
}

function roles(stmt, word) {
  const m = new RegExp(String.raw`\s${word}\s+(.*)$`).exec(stmt);
  return m ? m[1].split(',').map((g) => g.trim().replace(/"/g, '')) : [];
}

test('the plain init creates five tables', () => {
  assert.deepEqual(names(sql(), 'table').sort(), ['analytics_events', 'daily_caps', 'interview_requests', 'rate_limits', 'waitlist_signups']);
});

test('every table enables and forces row level security', () => {
  const s = `${sql(SUPA_RLS_PATH)} ${sql(SUPA_CAPS_PATH)}`;
  const tables = [...names(sql(SUPA_INIT_PATH), 'table'), ...names(sql(SUPA_CAPS_PATH), 'table')];
  assert.deepEqual(tables.sort(), ['analytics_events', 'daily_caps', 'interview_requests', 'rate_limits', 'waitlist_signups']);
  for (const t of tables) {
    const base = String.raw`alter\s+table\s+(?:only\s+)?` + Q + t + String.raw`"?\s+`;
    assert.match(s, new RegExp(base + 'enable row level security'), `${t} enable`);
    assert.match(s, new RegExp(base + 'force row level security'), `${t} force`);
  }
});

test('no policies and no grants to anon, authenticated or public', () => {
  const s = `${sql(SUPA_RLS_PATH)} ${sql(SUPA_CAPS_PATH)}`;
  assert.doesNotMatch(s, /create\s+policy/);
  for (const st of statements(s).filter((x) => x.startsWith('grant'))) {
    for (const g of roles(st, 'to')) assert.ok(!['anon', 'authenticated', 'public'].includes(g), st);
  }
});

test('every function revokes from public, anon, authenticated and grants service_role', () => {
  const stmts = statements(sql(SUPA_RLS_PATH));
  const fns = names(sql(SUPA_INIT_PATH), 'function');
  assert.ok(fns.includes('rate_limit_hit'));
  for (const fn of fns) {
    const revoked = stmts.filter((x) => x.startsWith('revoke') && x.includes(fn)).flatMap((x) => roles(x, 'from'));
    for (const g of ['public', 'anon', 'authenticated']) assert.ok(revoked.includes(g), `${fn} revoke ${g}`);
    assert.ok(
      stmts.some((x) => x.startsWith('grant execute') && x.includes(fn) && roles(x, 'to').includes('service_role')),
      `${fn} grant service_role`,
    );
  }
});

const V2_PATH = new URL('../../supabase/migrations/20261210000000_analytics_events_v2.sql', import.meta.url);

function v2() {
  return readFileSync(V2_PATH, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

test('20261210000000_analytics_events_v2.sql drops the check, renames page_view, then adds the six-name check', () => {
  const s = v2();
  const drop = s.search(/drop constraint if exists analytics_events_name_check/);
  const upd = s.search(/update public\.analytics_events set name = 'pageview' where name = 'page_view'/);
  const add = s.search(/add constraint analytics_events_name_check check \(name in \(/);
  assert.ok(drop >= 0, 'drop');
  assert.ok(upd > drop, 'update after drop');
  assert.ok(add > upd, 'add check after update');
  const list = /name in \(([^)]*)\)/.exec(s.slice(add))[1];
  const vals = [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(vals, ['cta_click', 'interactive_completed', 'interview_submitted', 'pageview', 'sources_opened', 'waitlist_submitted']);
});

test('20261210000000_analytics_events_v2.sql adds nullable label and visitor_hash with checks', () => {
  const s = v2();
  assert.match(s, /add column if not exists label text check \(label is null or char_length\(label\) <= 64\)/);
  assert.match(s, /add column if not exists visitor_hash text check \(visitor_hash is null or visitor_hash ~ '\^\[0-9a-f\]\{64\}\$'\)/);
  assert.doesNotMatch(s, /~\*/);
  assert.doesNotMatch(s, /not null/);
});

test('20261210000000_analytics_events_v2.sql adds no policies or grants to anon, authenticated or public', () => {
  const s = v2();
  assert.doesNotMatch(s, /create\s+policy/);
  assert.doesNotMatch(s, /row level security/);
  for (const st of statements(s).filter((x) => x.startsWith('grant'))) {
    for (const g of roles(st, 'to')) assert.ok(!['anon', 'authenticated', 'public'].includes(g), st);
  }
  assert.doesNotMatch(s, /create\s+(?:or\s+replace\s+)?function|create\s+(?:unique\s+)?index/);
});

test('rate_limit_hit params equal the rpc args in rate-limit.ts', () => {
  const st = statements(sql()).find((x) => /create\s+or\s+replace\s+function\s+public\.rate_limit_hit/.test(x));
  assert.ok(st);
  const params = /rate_limit_hit\s*\(([^)]*)\)/.exec(st)[1].split(',').map((p) => p.trim().split(/\s+/)[0]);
  const src = readFileSync(RL_PATH, 'utf8');
  const call = /rpc\(\s*"rate_limit_hit"\s*,\s*\{([\s\S]*?)\}/.exec(src);
  assert.ok(call);
  const keys = [...call[1].matchAll(/(p_\w+)\s*:/g)].map((m) => m[1]);
  assert.deepEqual([...params].sort(), [...keys].sort());
});
