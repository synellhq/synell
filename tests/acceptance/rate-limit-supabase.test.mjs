import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as mod from '../../src/lib/rate-limit.ts';

function need() {
  assert.equal(typeof mod.SupabaseRateLimitStore, 'function', 'rate-limit.ts exports SupabaseRateLimitStore');
  assert.equal(typeof mod.selectRateLimitStore, 'function', 'rate-limit.ts exports selectRateLimitStore');
  return mod;
}

// Client whose rpc relies on `this`, like supabase-js.
function client(respond) {
  return {
    calls: [],
    rpc(fn, args) {
      this.calls.push({ fn, args });
      return respond(fn, args);
    },
  };
}

test('hit calls rate_limit_hit with exact args and maps an allowed row', async () => {
  const { SupabaseRateLimitStore } = need();
  const c = client(async () => ({ data: [{ allowed: true, count: '2', retry_after_ms: '0' }], error: null }));
  const store = new SupabaseRateLimitStore(c);
  const r = await store.hit('waitlist:abc', 5, 600000, 1765281600000);
  assert.deepEqual(c.calls, [
    { fn: 'rate_limit_hit', args: { p_key: 'waitlist:abc', p_limit: 5, p_window_ms: 600000, p_now_ms: 1765281600000 } },
  ]);
  assert.deepEqual(r, { allowed: true, count: 2, retryAfterMs: 0 });
});

test('maps a denied single-object row and works through rateLimit', async () => {
  const { SupabaseRateLimitStore, rateLimit } = need();
  const c = client(async () => ({ data: { allowed: false, count: 5, retry_after_ms: '4500' }, error: null }));
  const store = new SupabaseRateLimitStore(c);
  assert.deepEqual(await store.hit('k', 5, 10000, 42), { allowed: false, count: 5, retryAfterMs: 4500 });
  const out = await rateLimit('k2', { limit: 3, windowMs: 1000, store, now: 123 });
  assert.equal(out.ok, false);
  assert.equal(out.retryAfter, 5);
  assert.deepEqual(c.calls[1].args, { p_key: 'k2', p_limit: 3, p_window_ms: 1000, p_now_ms: 123 });
});

test('coerces bigint count', async () => {
  const { SupabaseRateLimitStore } = need();
  const store = new SupabaseRateLimitStore(client(async () => ({ data: [{ allowed: true, count: 3n, retry_after_ms: 0n }], error: null })));
  assert.deepEqual(await store.hit('k', 5, 1000, 1), { allowed: true, count: 3, retryAfterMs: 0 });
});

test('fails closed on a resolved error and on a rejected rpc', async () => {
  const { SupabaseRateLimitStore } = need();
  const errStore = new SupabaseRateLimitStore(client(async () => ({ data: null, error: { message: 'boom' } })));
  await assert.rejects(() => errStore.hit('k', 5, 1000, 1));
  const rejStore = new SupabaseRateLimitStore(client(() => Promise.reject(new Error('network down'))));
  await assert.rejects(() => rejStore.hit('k', 5, 1000, 1));
});

test('throws on malformed rows', async () => {
  const { SupabaseRateLimitStore } = need();
  const bad = [
    null,
    [],
    [{ count: 1, retry_after_ms: 0 }],
    [{ allowed: 'true', count: 1, retry_after_ms: 0 }],
    [{ allowed: true, count: 'abc', retry_after_ms: 0 }],
    [{ allowed: true, count: -1, retry_after_ms: 0 }],
    [{ allowed: false, count: 5, retry_after_ms: Number.NaN }],
    [{ allowed: false, count: 5 }],
  ];
  for (const data of bad) {
    const store = new SupabaseRateLimitStore(client(async () => ({ data, error: null })));
    await assert.rejects(() => store.hit('k', 5, 1000, 1), `should throw for ${JSON.stringify(data)}`);
  }
});

test('selector: flag on + client -> Supabase; flag off -> memory; flag on without client throws', () => {
  const { selectRateLimitStore, SupabaseRateLimitStore, MemoryRateLimitStore } = need();
  const c = client(async () => ({ data: null, error: null }));
  assert.ok(selectRateLimitStore({ features: { supabase: true }, client: c }) instanceof SupabaseRateLimitStore);
  assert.ok(selectRateLimitStore({ features: { supabase: false }, client: c }) instanceof MemoryRateLimitStore);
  assert.ok(selectRateLimitStore({ features: { supabase: false } }) instanceof MemoryRateLimitStore);
  assert.throws(() => selectRateLimitStore({ features: { supabase: true } }));
});

test('rate-limit.ts does not import env.ts', () => {
  need();
  const src = readFileSync(join(process.cwd(), 'src/lib/rate-limit.ts'), 'utf8');
  assert.doesNotMatch(src, /from\s+['"][^'"]*\/env(\.ts)?['"]/);
  assert.doesNotMatch(src, /server-only/);
});
