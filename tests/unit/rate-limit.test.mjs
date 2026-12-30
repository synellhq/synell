import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  rateLimit,
  withRateLimit,
  checkAdminAccount,
  MemoryRateLimitStore,
  setRateLimitStore,
  __resetRateLimits,
  TOO_MANY_REQUESTS,
  ADMIN_LOCKOUT_MESSAGE,
} from '../../src/lib/rate-limit.ts';
import { clientIpHash, hashIp } from '../../src/lib/client-ip.ts';

const T0 = Date.parse('2026-12-09T12:00:00.000Z');
const MIN = 60 * 1000;
const SALT = 'unit-salt';
const ipKey = (trustProxy) => (r) => clientIpHash(r.headers, { trustProxy, salt: SALT });
const ok = async () => Response.json({ ok: true });
const mk = (headers) => new Request('http://localhost/api/x', { method: 'POST', headers });

beforeEach(() => {
  __resetRateLimits();
  mock.timers.enable({ apis: ['Date'], now: T0 });
});

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
  __resetRateLimits();
});

test('trips at N+1 and resets after the window', async () => {
  const opts = { limit: 2, windowMs: 5_000 };
  assert.equal((await rateLimit('k', opts)).remaining, 1);
  assert.equal((await rateLimit('k', opts)).remaining, 0);
  const b = await rateLimit('k', opts);
  assert.deepEqual(b, { ok: false, remaining: 0, retryAfter: 5 });
  mock.timers.setTime(T0 + 5_000);
  assert.equal((await rateLimit('k', opts)).ok, true);
});

test('sliding window: rejected hits are not recorded', async () => {
  const opts = { limit: 2, windowMs: 10_000 };
  await rateLimit('s', opts);
  mock.timers.setTime(T0 + 4_000);
  await rateLimit('s', opts);
  mock.timers.setTime(T0 + 8_000);
  assert.equal((await rateLimit('s', opts)).ok, false);
  mock.timers.setTime(T0 + 10_000);
  assert.equal((await rateLimit('s', opts)).ok, true, 'first slid out');
  mock.timers.setTime(T0 + 10_500);
  const r = await rateLimit('s', opts);
  assert.equal(r.ok, false);
  assert.equal(r.retryAfter, 4, 'the 4s hit expires at 14s');
});

test('limit 0, negative or non-finite blocks', async () => {
  assert.equal((await rateLimit('z', { limit: 0, windowMs: 1000 })).ok, false);
  assert.equal((await rateLimit('z', { limit: -1, windowMs: 1000 })).ok, false);
  assert.equal((await rateLimit('z', { limit: Number.NaN, windowMs: 1000 })).ok, false);
  assert.equal((await rateLimit('z', { limit: Infinity, windowMs: 1000 })).ok, false);
  assert.ok((await rateLimit('z', { limit: 0, windowMs: 1000 })).retryAfter >= 1);
});

test('LRU eviction and recency refresh', async () => {
  const store = new MemoryRateLimitStore({ maxKeys: 2 });
  const opts = { limit: 1, windowMs: MIN, store };
  await rateLimit('a', opts);
  await rateLimit('b', opts);
  assert.equal((await rateLimit('a', opts)).ok, false, 'refreshes a, b is now oldest');
  await rateLimit('c', opts);
  assert.equal((await rateLimit('a', opts)).ok, false, 'a survived');
  assert.equal((await rateLimit('b', opts)).ok, true, 'b was evicted');
});

test('default maxKeys is 10k', async () => {
  const store = new MemoryRateLimitStore();
  const opts = { limit: 1, windowMs: MIN, store };
  for (let i = 0; i <= 10_000; i++) await rateLimit(`k${i}`, opts);
  assert.equal((await rateLimit('k0', opts)).ok, true, 'k0 evicted');
  assert.equal((await rateLimit('k10000', opts)).ok, false);
});

test('429 body and Retry-After header', async () => {
  const h = withRateLimit(ok, 'interview', { ipKey: ipKey(false) });
  for (let i = 0; i < 3; i++) assert.equal((await h(mk({ 'x-real-ip': '1.2.3.4' }))).status, 200);
  const res = await h(mk({ 'x-real-ip': '1.2.3.4' }));
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: TOO_MANY_REQUESTS });
  assert.equal(res.headers.get('Retry-After'), '600');
});

test('passes original arguments to the handler', async () => {
  const seen = [];
  const h = withRateLimit(async (req, ctx) => { seen.push([req, ctx]); return new Response('x'); }, 'events', { ipKey: () => 'ip' });
  const r = mk({});
  const ctx = { params: { id: '1' } };
  await h(r, ctx);
  assert.equal(seen[0][0], r);
  assert.equal(seen[0][1], ctx);
});

test('isolation per route and per IP', async () => {
  const opts = { ipKey: ipKey(false) };
  const interview = withRateLimit(ok, 'interview', opts);
  const waitlist = withRateLimit(ok, 'waitlist', opts);
  for (let i = 0; i < 3; i++) await interview(mk({ 'x-real-ip': '2.2.2.2' }));
  assert.equal((await interview(mk({ 'x-real-ip': '2.2.2.2' }))).status, 429);
  assert.equal((await interview(mk({ 'x-real-ip': '3.3.3.3' }))).status, 200);
  assert.equal((await waitlist(mk({ 'x-real-ip': '2.2.2.2' }))).status, 200);
});

test('adminApi uses the session key and falls back to ipKey', async () => {
  const keys = [];
  const inner = new MemoryRateLimitStore();
  setRateLimitStore({ hit: (k, l, w, n) => { keys.push(k); return inner.hit(k, l, w, n); } });
  const h = withRateLimit(ok, 'adminApi', { ipKey: ipKey(false), key: (r) => r.headers.get('x-session') });
  await h(mk({ 'x-session': 'sessA', 'x-real-ip': '7.7.7.7' }));
  await h(mk({ 'x-session': '', 'x-real-ip': '7.7.7.7' }));
  await h(mk({ 'x-real-ip': '7.7.7.7' }));
  assert.equal(keys[0], 'adminApi:sessA');
  assert.equal(keys[1], `adminApi:${hashIp('7.7.7.7', SALT)}`, 'empty session falls back');
  assert.equal(keys[2], `adminApi:${hashIp('7.7.7.7', SALT)}`, 'missing session falls back');
  for (let i = 0; i < 59; i++) await h(mk({ 'x-session': 'sessA', 'x-real-ip': `8.8.8.${i}` }));
  assert.equal((await h(mk({ 'x-session': 'sessA', 'x-real-ip': '9.9.9.9' }))).status, 429);
});

test('TypeError when ipKey is missing', () => {
  assert.throws(() => withRateLimit(ok, 'waitlist'), TypeError);
  assert.throws(() => withRateLimit(ok, 'waitlist', {}), TypeError);
  assert.throws(() => withRateLimit(ok, 'waitlist', { ipKey: 'nope' }), TypeError);
  assert.throws(() => withRateLimit(ok, 'waitlist', { key: () => 'x' }), TypeError);
});

test('trustProxy=false: rotating x-forwarded-for with the same x-real-ip trips at N+1', async () => {
  const h = withRateLimit(ok, 'interview', { ipKey: ipKey(false) });
  for (let i = 0; i < 3; i++) {
    assert.equal((await h(mk({ 'x-forwarded-for': `10.1.1.${i}`, 'x-real-ip': '198.51.100.5' }))).status, 200);
  }
  assert.equal((await h(mk({ 'x-forwarded-for': '10.1.1.200', 'x-real-ip': '198.51.100.5' }))).status, 429);
});

test('trustProxy=true: first x-forwarded-for entry is the salted key', async () => {
  const keys = [];
  const inner = new MemoryRateLimitStore();
  setRateLimitStore({ hit: (k, l, w, n) => { keys.push(k); return inner.hit(k, l, w, n); } });
  const h = withRateLimit(ok, 'interview', { ipKey: ipKey(true) });
  for (let i = 0; i < 3; i++) {
    assert.equal((await h(mk({ 'x-forwarded-for': `203.0.113.9, 10.0.0.${i}`, 'x-real-ip': `198.51.100.${i}` }))).status, 200);
  }
  assert.equal((await h(mk({ 'x-forwarded-for': '203.0.113.9, 10.0.0.50', 'x-real-ip': '198.51.100.50' }))).status, 429);
  assert.equal(keys[0], `interview:${hashIp('203.0.113.9', SALT)}`);
  for (const k of keys) assert.ok(!k.includes('203.0.113') && !k.includes('198.51.100'));
});

test('checkAdminAccount locks per normalised account with a message', async () => {
  const keys = [];
  const inner = new MemoryRateLimitStore();
  setRateLimitStore({ hit: (k, l, w, n) => { keys.push(k); return inner.hit(k, l, w, n); } });
  for (let i = 0; i < 10; i++) assert.equal((await checkAdminAccount(i % 2 ? ' Admin ' : 'admin')).ok, true);
  const r = await checkAdminAccount('ADMIN');
  assert.deepEqual(r, { ok: false, retryAfter: 3600, message: ADMIN_LOCKOUT_MESSAGE });
  assert.ok(keys.every((k) => k.startsWith('adminLoginAccount:') && !k.toLowerCase().includes('admin', 18)));
  assert.equal((await checkAdminAccount('other')).ok, true);
  assert.equal((await checkAdminAccount('admin', T0 + 60 * MIN)).ok, true, 'explicit now unlocks');
});
