import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SupabaseRateLimitStore,
  MemoryRateLimitStore,
  selectRateLimitStore,
  rateLimit,
} from '../../src/lib/rate-limit.ts';

// Mock client whose rpc depends on `this`, like supabase-js.
function mockClient(respond) {
  return {
    calls: [],
    rpc(fn, args) {
      this.calls.push({ fn, args });
      return respond(fn, args);
    },
  };
}

const ok = (data) => mockClient(async () => ({ data, error: null }));

test('constructor rejects a client without rpc', () => {
  assert.throws(() => new SupabaseRateLimitStore(undefined), TypeError);
  assert.throws(() => new SupabaseRateLimitStore({}), TypeError);
});

test('calls rate_limit_hit with exactly the four args', async () => {
  const c = ok([{ allowed: true, count: 1, retry_after_ms: 0 }]);
  const store = new SupabaseRateLimitStore(c);
  await store.hit('waitlist:abc', 5, 600000, 1765281600000);
  assert.deepEqual(c.calls, [
    { fn: 'rate_limit_hit', args: { p_key: 'waitlist:abc', p_limit: 5, p_window_ms: 600000, p_now_ms: 1765281600000 } },
  ]);
});

test('rateLimit passes store and now through to the rpc', async () => {
  const c = ok({ allowed: true, count: 1, retry_after_ms: 0 });
  const store = new SupabaseRateLimitStore(c);
  const out = await rateLimit('k', { limit: 3, windowMs: 1000, store, now: 123 });
  assert.deepEqual(out, { ok: true, remaining: 2, retryAfter: 0 });
  assert.deepEqual(c.calls[0], { fn: 'rate_limit_hit', args: { p_key: 'k', p_limit: 3, p_window_ms: 1000, p_now_ms: 123 } });
});

test('maps allowed rows with retryAfterMs 0', async () => {
  const store = new SupabaseRateLimitStore(ok([{ allowed: true, count: 2, retry_after_ms: 999 }]));
  assert.deepEqual(await store.hit('k', 5, 1000, 1), { allowed: true, count: 2, retryAfterMs: 0 });
});

test('maps denied single-object rows', async () => {
  const store = new SupabaseRateLimitStore(ok({ allowed: false, count: 5, retry_after_ms: 4500 }));
  assert.deepEqual(await store.hit('k', 5, 1000, 1), { allowed: false, count: 5, retryAfterMs: 4500 });
  const out = await rateLimit('k', { limit: 5, windowMs: 1000, store, now: 1 });
  assert.deepEqual(out, { ok: false, remaining: 0, retryAfter: 5 });
});

test('uses the first row of an array', async () => {
  const store = new SupabaseRateLimitStore(
    ok([
      { allowed: false, count: 3, retry_after_ms: 10 },
      { allowed: true, count: 0, retry_after_ms: 0 },
    ]),
  );
  assert.deepEqual(await store.hit('k', 3, 1000, 1), { allowed: false, count: 3, retryAfterMs: 10 });
});

test('coerces numeric strings and bigints', async () => {
  const s1 = new SupabaseRateLimitStore(ok([{ allowed: false, count: '4', retry_after_ms: '250' }]));
  assert.deepEqual(await s1.hit('k', 4, 1000, 1), { allowed: false, count: 4, retryAfterMs: 250 });
  const s2 = new SupabaseRateLimitStore(ok([{ allowed: true, count: 3n, retry_after_ms: 0n }]));
  assert.deepEqual(await s2.hit('k', 5, 1000, 1), { allowed: true, count: 3, retryAfterMs: 0 });
});

test('resolved error throws with rate_limit_hit in the message', async () => {
  const store = new SupabaseRateLimitStore(mockClient(async () => ({ data: null, error: { message: 'boom' } })));
  await assert.rejects(() => store.hit('k', 5, 1000, 1), /rate_limit_hit/);
});

test('rejected rpc propagates', async () => {
  const store = new SupabaseRateLimitStore(mockClient(() => Promise.reject(new Error('network down'))));
  await assert.rejects(() => store.hit('k', 5, 1000, 1), /network down/);
});

test('malformed rows throw', async () => {
  const bad = [
    null,
    undefined,
    [],
    [null],
    ['row'],
    [{ count: 1, retry_after_ms: 0 }],
    [{ allowed: 'true', count: 1, retry_after_ms: 0 }],
    [{ allowed: 1, count: 1, retry_after_ms: 0 }],
    [{ allowed: true, count: 'abc', retry_after_ms: 0 }],
    [{ allowed: true, count: Number.NaN, retry_after_ms: 0 }],
    [{ allowed: true, count: -1, retry_after_ms: 0 }],
    [{ allowed: false, count: 5, retry_after_ms: -10 }],
    [{ allowed: false, count: 5, retry_after_ms: Number.POSITIVE_INFINITY }],
    [{ allowed: false, count: 5 }],
    [{ allowed: true, retry_after_ms: 0 }],
  ];
  for (const data of bad) {
    const store = new SupabaseRateLimitStore(ok(data));
    await assert.rejects(() => store.hit('k', 5, 1000, 1), `should throw for ${String(JSON.stringify(data))}`);
  }
});

test('selectRateLimitStore: flag on with client returns Supabase store', () => {
  const store = selectRateLimitStore({ features: { supabase: true }, client: ok(null) });
  assert.ok(store instanceof SupabaseRateLimitStore);
});

test('selectRateLimitStore: flag off returns memory store, even with a client', () => {
  assert.ok(selectRateLimitStore({ features: { supabase: false } }) instanceof MemoryRateLimitStore);
  assert.ok(selectRateLimitStore({ features: { supabase: false }, client: ok(null) }) instanceof MemoryRateLimitStore);
});

test('selectRateLimitStore: flag on without client throws TypeError', () => {
  assert.throws(() => selectRateLimitStore({ features: { supabase: true } }), TypeError);
});
