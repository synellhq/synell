import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SQL_PATH = new URL('../../supabase/migrations/20261209000000_init.sql', import.meta.url);
const RL_PATH = new URL('../../src/lib/rate-limit.ts', import.meta.url);
const Q = String.raw`(?:"?public"?\.)?"?`;

function sql() {
  return readFileSync(SQL_PATH, 'utf8')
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

test('every table enables and forces row level security', () => {
  const s = sql();
  const tables = names(s, 'table');
  assert.deepEqual(tables.sort(), ['analytics_events', 'interview_requests', 'rate_limits', 'waitlist_signups']);
  for (const t of tables) {
    const base = String.raw`alter\s+table\s+(?:only\s+)?` + Q + t + String.raw`"?\s+`;
    assert.match(s, new RegExp(base + 'enable row level security'), `${t} enable`);
    assert.match(s, new RegExp(base + 'force row level security'), `${t} force`);
  }
});

test('no policies and no grants to anon, authenticated or public', () => {
  const s = sql();
  assert.doesNotMatch(s, /create\s+policy/);
  for (const st of statements(s).filter((x) => x.startsWith('grant'))) {
    for (const g of roles(st, 'to')) assert.ok(!['anon', 'authenticated', 'public'].includes(g), st);
  }
});

test('every function revokes from public, anon, authenticated and grants service_role', () => {
  const s = sql();
  const stmts = statements(s);
  const fns = names(s, 'function');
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
