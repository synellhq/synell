import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  consumeDaily,
  allowConfirmationEmail,
  __resetCaps,
  setCapsStore,
  PostgresCapsStore,
  MemoryCapsStore,
  selectCapsStore,
} from '../../src/lib/caps.ts';

const HOUR = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR;
let warns;

beforeEach(() => {
  __resetCaps();
  warns = [];
  mock.method(console, 'warn', (...args) => {
    warns.push(args.join(' '));
  });
});

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
  __resetCaps();
});

const capLogs = (kind) => warns.filter((w) => w.includes('cap_reached') && w.includes(kind)).length;

test('stops at the cap and skips cap+1', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T12:00:00.000Z') });
  assert.equal(await consumeDaily('email', 2), true);
  assert.equal(await consumeDaily('email', 2), true);
  assert.equal(await consumeDaily('email', 2), false);
  assert.equal(await consumeDaily('email', 2), false);
});

test('cap 0, NaN, negative and Infinity-like invalid caps block without throwing', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T12:00:00.000Z') });
  assert.equal(await consumeDaily('signup', 0), false);
  await assert.doesNotReject(() => consumeDaily('event', Number.NaN));
  assert.equal(await consumeDaily('event', Number.NaN), false);
  assert.equal(await consumeDaily('email', -5), false);
  assert.equal(await consumeDaily('email', Number.POSITIVE_INFINITY), false);
});

test('fractional caps are floored', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T12:00:00.000Z') });
  assert.equal(await consumeDaily('signup', 1.9), true);
  assert.equal(await consumeDaily('signup', 1.9), false);
});

test('kinds are independent', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T12:00:00.000Z') });
  assert.equal(await consumeDaily('signup', 1), true);
  assert.equal(await consumeDaily('signup', 1), false);
  assert.equal(await consumeDaily('event', 1), true);
  assert.equal(await consumeDaily('email', 1), true);
});

test('resets between 23:59:59.999 and 00:00:00.000 UTC', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T23:59:59.999Z') });
  assert.equal(await consumeDaily('event', 1), true);
  assert.equal(await consumeDaily('event', 1), false);
  mock.timers.setTime(Date.parse('2026-12-10T00:00:00.000Z'));
  assert.equal(await consumeDaily('event', 1), true);
  assert.equal(await consumeDaily('event', 1), false);
});

test('cap_reached is logged once per kind per day and again next day', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T10:00:00.000Z') });
  await consumeDaily('signup', 1);
  await consumeDaily('signup', 1);
  await consumeDaily('signup', 1);
  await consumeDaily('email', 0);
  await consumeDaily('email', 0);
  assert.equal(capLogs('signup'), 1);
  assert.equal(capLogs('email'), 1);
  assert.ok(warns.some((w) => w.includes('2026-12-09')), 'log includes the UTC day');
  mock.timers.setTime(Date.parse('2026-12-10T10:00:00.000Z'));
  await consumeDaily('signup', 1);
  await consumeDaily('signup', 1);
  await consumeDaily('signup', 1);
  assert.equal(capLogs('signup'), 2);
});

test('confirmation email boundary at exactly 24h with normalisation', async () => {
  const t0 = Date.parse('2026-12-09T10:00:00.000Z');
  mock.timers.enable({ apis: ['Date'], now: t0 });
  assert.equal(await allowConfirmationEmail('  Ana@Example.COM '), true);
  assert.equal(await allowConfirmationEmail('ana@example.com'), false);
  assert.equal(await allowConfirmationEmail('other@example.com'), true);
  mock.timers.setTime(t0 + 24 * HOUR - 1);
  assert.equal(await allowConfirmationEmail('ANA@example.com  '), false);
  mock.timers.setTime(t0 + 24 * HOUR);
  assert.equal(await allowConfirmationEmail('ana@example.com'), true);
  assert.equal(await allowConfirmationEmail('ana@example.com'), false);
  assert.ok(!warns.some((w) => /ana@example\.com/i.test(w)));
});

// ---------- PostgresCapsStore with a fake postgres.js tag ----------

// Mimics the atomic upsert on daily_caps and returns rate_limit_hit rows.
function fakeSql(opts = {}) {
  const counts = new Map();
  const calls = [];
  const sql = async (strings, ...values) => {
    const text = strings.join('?');
    calls.push({ text, values });
    await Promise.resolve();
    if (opts.fail) throw new Error('db down');
    if (/daily_caps/i.test(text)) {
      const [kind, day, cap] = values;
      const key = `${kind}|${day}`;
      const cur = counts.get(key);
      if (cur === undefined) { counts.set(key, 1); return [{ count: 1 }]; }
      if (cur < Number(cap)) { counts.set(key, cur + 1); return [{ count: cur + 1 }]; }
      return [];
    }
    if (/rate_limit_hit/i.test(text)) {
      return opts.rl ? opts.rl(values) : [{ allowed: true, count: 1, retry_after_ms: '0' }];
    }
    throw new Error('unexpected query');
  };
  sql.begin = (cb) => cb(sql);
  sql.calls = calls;
  sql.counts = counts;
  return sql;
}

test('PostgresCapsStore constructor rejects a non-function sql', () => {
  assert.throws(() => new PostgresCapsStore(undefined), TypeError);
  assert.throws(() => new PostgresCapsStore({}), TypeError);
});

test('Postgres: N+1 concurrent consumes give exactly N allowed and denied calls do not increment', async () => {
  const sql = fakeSql();
  setCapsStore(new PostgresCapsStore(sql));
  const now = new Date('2026-12-09T12:00:00.000Z');
  const results = await Promise.all(Array.from({ length: 6 }, () => consumeDaily('signup', 5, now)));
  assert.equal(results.filter(Boolean).length, 5);
  assert.equal(await consumeDaily('signup', 5, now), false);
  assert.equal(await consumeDaily('signup', 5, now), false);
  assert.equal(sql.counts.get('signup|2026-12-09'), 5);
  assert.equal(capLogs('signup'), 1);
  for (const c of sql.calls) {
    assert.match(c.text, /insert into public\.daily_caps/);
    assert.match(c.text, /on conflict \(kind, day\) do update/);
    for (const cast of ['::text', '::date', '::integer']) assert.ok(c.text.includes(cast));
    assert.deepEqual(c.values, ['signup', '2026-12-09', 5]);
  }
});

test('Postgres: cap 0 and invalid caps never query', async () => {
  const sql = fakeSql();
  setCapsStore(new PostgresCapsStore(sql));
  const now = new Date('2026-12-09T12:00:00.000Z');
  assert.equal(await consumeDaily('event', 0, now), false);
  assert.equal(await consumeDaily('event', Number.NaN, now), false);
  assert.equal(await consumeDaily('event', -1, now), false);
  assert.equal(await consumeDaily('event', Number.POSITIVE_INFINITY, now), false);
  assert.equal(sql.calls.length, 0);
});

test('Postgres: UTC rollover starts a new day bucket', async () => {
  const sql = fakeSql();
  setCapsStore(new PostgresCapsStore(sql));
  assert.equal(await consumeDaily('email', 1, new Date('2026-12-09T23:59:59.999Z')), true);
  assert.equal(await consumeDaily('email', 1, new Date('2026-12-09T23:59:59.999Z')), false);
  assert.equal(await consumeDaily('email', 1, new Date('2026-12-10T00:00:00.000Z')), true);
  assert.equal(sql.calls[2].values[1], '2026-12-10');
});

test('Postgres: a DB error resolves false and logs nothing', async () => {
  setCapsStore(new PostgresCapsStore(fakeSql({ fail: true })));
  assert.equal(await consumeDaily('signup', 10), false);
  assert.equal(await allowConfirmationEmail('a@example.com'), false);
  assert.ok(!warns.some((w) => /db down|a@example\.com/.test(w)));
});

test('Postgres: confirmation uses confirm:<sha256> with limit 1 and a 24h window', async () => {
  let allowed = true;
  const sql = fakeSql({ rl: () => [{ allowed, count: 1, retry_after_ms: '0' }] });
  setCapsStore(new PostgresCapsStore(sql));
  const t = Date.parse('2026-12-09T10:00:00.000Z');
  assert.equal(await allowConfirmationEmail(' Ana@Example.com ', new Date(t)), true);
  allowed = false;
  assert.equal(await allowConfirmationEmail('ana@example.com', new Date(t + 1)), false);
  const hash = createHash('sha256').update('ana@example.com').digest('hex');
  assert.deepEqual(sql.calls[0].values, [`confirm:${hash}`, 1, DAY_MS, t]);
  assert.deepEqual(sql.calls[1].values, [`confirm:${hash}`, 1, DAY_MS, t + 1]);
  for (const cast of ['::text', '::integer', '::bigint']) assert.ok(sql.calls[0].text.includes(cast));
  assert.ok(!JSON.stringify(sql.calls).includes('example.com'));
});

test('Postgres: a non-boolean allowed resolves false', async () => {
  setCapsStore(new PostgresCapsStore(fakeSql({ rl: () => [{ allowed: 'yes' }] })));
  assert.equal(await allowConfirmationEmail('a@example.com'), false);
  setCapsStore(new PostgresCapsStore(fakeSql({ rl: () => [] })));
  assert.equal(await allowConfirmationEmail('a@example.com'), false);
});

test('selectCapsStore picks postgres with sql, throws without it, memory otherwise', () => {
  assert.ok(selectCapsStore({ features: { postgres: true }, sql: fakeSql() }) instanceof PostgresCapsStore);
  assert.throws(() => selectCapsStore({ features: { postgres: true } }), TypeError);
  assert.ok(selectCapsStore({ features: {} }) instanceof MemoryCapsStore);
  assert.ok(selectCapsStore({ features: { postgres: false }, sql: fakeSql() }) instanceof MemoryCapsStore);
});
