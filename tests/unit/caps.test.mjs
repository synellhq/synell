import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { consumeDaily, allowConfirmationEmail, __resetCaps } from '../../src/lib/caps.ts';

const HOUR = 60 * 60 * 1000;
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

test('stops at the cap and skips cap+1', () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T12:00:00.000Z') });
  assert.equal(consumeDaily('email', 2), true);
  assert.equal(consumeDaily('email', 2), true);
  assert.equal(consumeDaily('email', 2), false);
  assert.equal(consumeDaily('email', 2), false);
});

test('cap 0, NaN, negative and Infinity-like invalid caps block without throwing', () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T12:00:00.000Z') });
  assert.equal(consumeDaily('signup', 0), false);
  assert.doesNotThrow(() => consumeDaily('event', Number.NaN));
  assert.equal(consumeDaily('event', Number.NaN), false);
  assert.equal(consumeDaily('email', -5), false);
  assert.equal(consumeDaily('email', Number.POSITIVE_INFINITY), false);
});

test('fractional caps are floored', () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T12:00:00.000Z') });
  assert.equal(consumeDaily('signup', 1.9), true);
  assert.equal(consumeDaily('signup', 1.9), false);
});

test('kinds are independent', () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T12:00:00.000Z') });
  assert.equal(consumeDaily('signup', 1), true);
  assert.equal(consumeDaily('signup', 1), false);
  assert.equal(consumeDaily('event', 1), true);
  assert.equal(consumeDaily('email', 1), true);
});

test('resets between 23:59:59.999 and 00:00:00.000 UTC', () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T23:59:59.999Z') });
  assert.equal(consumeDaily('event', 1), true);
  assert.equal(consumeDaily('event', 1), false);
  mock.timers.setTime(Date.parse('2026-12-10T00:00:00.000Z'));
  assert.equal(consumeDaily('event', 1), true);
  assert.equal(consumeDaily('event', 1), false);
});

test('cap_reached is logged once per kind per day and again next day', () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T10:00:00.000Z') });
  consumeDaily('signup', 1);
  consumeDaily('signup', 1);
  consumeDaily('signup', 1);
  consumeDaily('email', 0);
  consumeDaily('email', 0);
  assert.equal(capLogs('signup'), 1);
  assert.equal(capLogs('email'), 1);
  assert.ok(warns.some((w) => w.includes('2026-12-09')), 'log includes the UTC day');
  mock.timers.setTime(Date.parse('2026-12-10T10:00:00.000Z'));
  consumeDaily('signup', 1);
  consumeDaily('signup', 1);
  consumeDaily('signup', 1);
  assert.equal(capLogs('signup'), 2);
});

test('confirmation email boundary at exactly 24h with normalisation', () => {
  const t0 = Date.parse('2026-12-09T10:00:00.000Z');
  mock.timers.enable({ apis: ['Date'], now: t0 });
  assert.equal(allowConfirmationEmail('  Ana@Example.COM '), true);
  assert.equal(allowConfirmationEmail('ana@example.com'), false);
  assert.equal(allowConfirmationEmail('other@example.com'), true);
  mock.timers.setTime(t0 + 24 * HOUR - 1);
  assert.equal(allowConfirmationEmail('ANA@example.com  '), false);
  mock.timers.setTime(t0 + 24 * HOUR);
  assert.equal(allowConfirmationEmail('ana@example.com'), true);
  assert.equal(allowConfirmationEmail('ana@example.com'), false);
  assert.ok(!warns.some((w) => /ana@example\.com/i.test(w)));
});
