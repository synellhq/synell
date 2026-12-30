import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PostgresRateLimitStore,
  SupabaseRateLimitStore,
  MemoryRateLimitStore,
  selectRateLimitStore,
  rateLimit,
} from '../../src/lib/rate-limit.ts';

// Fake postgres.js tag: records each query and answers with `respond(values)`.
function fakeSql(respond) {
  const calls = [];
  const sql = (strings, ...values) => {
    calls.push({ text: strings.join('?'), values });
    try {
      return Promise.resolve(respond(values));
    } catch (err) {
      return Promise.reject(err);
    }
  };
  sql.begin = (cb) => cb(sql);
  sql.calls = calls;
  return sql;
}

const rows = (...r) => fakeSql(() => r);

test('constructor rejects a non-function sql', () => {
  assert.throws(() => new PostgresRateLimitStore(undefined), TypeError);
  assert.throws(() => new PostgresRateLimitStore({}), TypeError);
});

test('runs one query with casts and params [key, limit, windowMs, nowMs]', async () => {
  const sql = rows({ allowed: true, count: 1, retry_after_ms: 0 });
  await new PostgresRateLimitStore(sql).hit('waitlist:abc', 5, 600000, 1765281600000);
  assert.equal(sql.calls.length, 1);
  const { text, values } = sql.calls[0];
  assert.match(text, /select \* from public\.rate_limit_hit\(/);
  assert.ok(text.includes('?::text, ?::integer, ?::bigint, ?::bigint'));
  assert.deepEqual(values, ['waitlist:abc', 5, 600000, 1765281600000]);
});

test('parses bigint strings and zeroes retryAfter when allowed', async () => {
  const store = new PostgresRateLimitStore(rows({ allowed: true, count: '3', retry_after_ms: '999' }));
  assert.deepEqual(await store.hit('k', 5, 1000, 0), { allowed: true, count: 3, retryAfterMs: 0 });
  const big = new PostgresRateLimitStore(rows({ allowed: true, count: 2n, retry_after_ms: 0n }));
  assert.deepEqual(await big.hit('k', 5, 1000, 0), { allowed: true, count: 2, retryAfterMs: 0 });
});

test('deny returns retryAfter and rateLimit rounds it up to seconds', async () => {
  const store = new PostgresRateLimitStore(rows({ allowed: false, count: '5', retry_after_ms: '1500' }));
  assert.deepEqual(await store.hit('k', 5, 60000, 0), { allowed: false, count: 5, retryAfterMs: 1500 });
  assert.deepEqual(await rateLimit('k', { limit: 5, windowMs: 60000, store, now: 0 }), {
    ok: false,
    remaining: 0,
    retryAfter: 2,
  });
});

test('bad rows reject', async () => {
  const bad = [
    [],
    [null],
    ['row'],
    [[{ allowed: true, count: 1, retry_after_ms: 0 }]],
    [{ count: 1, retry_after_ms: 0 }],
    [{ allowed: 'true', count: 1, retry_after_ms: 0 }],
    [{ allowed: true, retry_after_ms: 0 }],
    [{ allowed: true, count: null, retry_after_ms: 0 }],
    [{ allowed: true, count: '', retry_after_ms: 0 }],
    [{ allowed: true, count: 'NaN', retry_after_ms: 0 }],
    [{ allowed: false, count: 1, retry_after_ms: '-5' }],
    [{ allowed: false, count: 1 }],
  ];
  for (const r of bad) {
    await assert.rejects(new PostgresRateLimitStore(fakeSql(() => r)).hit('k', 1, 1000, 0), `rejects ${JSON.stringify(r)}`);
  }
});

test('DB rejection propagates (fails closed)', async () => {
  const sql = fakeSql(() => {
    throw new Error('db down');
  });
  await assert.rejects(new PostgresRateLimitStore(sql).hit('k', 1, 1000, 0), /db down/);
  await assert.rejects(rateLimit('k', { limit: 1, windowMs: 1000, store: new PostgresRateLimitStore(sql), now: 0 }));
});

test('selectRateLimitStore: postgres wins, needs sql, otherwise supabase or memory', () => {
  const sql = rows({ allowed: true, count: 1, retry_after_ms: 0 });
  const client = { rpc: async () => ({ data: null, error: null }) };
  assert.ok(selectRateLimitStore({ features: { supabase: false, postgres: true }, sql }) instanceof PostgresRateLimitStore);
  assert.ok(
    selectRateLimitStore({ features: { supabase: true, postgres: true }, sql, client }) instanceof PostgresRateLimitStore,
  );
  assert.throws(() => selectRateLimitStore({ features: { supabase: false, postgres: true } }), TypeError);
  assert.throws(() => selectRateLimitStore({ features: { supabase: true, postgres: true }, client }), TypeError);
  assert.ok(selectRateLimitStore({ features: { supabase: true }, client, sql }) instanceof SupabaseRateLimitStore);
  assert.ok(selectRateLimitStore({ features: { supabase: false, postgres: false }, sql }) instanceof MemoryRateLimitStore);
  assert.ok(selectRateLimitStore({ features: { supabase: false } }) instanceof MemoryRateLimitStore);
});
