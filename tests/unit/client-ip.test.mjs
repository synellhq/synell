import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { hashIp, clientIpHash } from '../../src/lib/client-ip.ts';

const SALT = 'unit-salt';
const trusted = { trustProxy: true, salt: SALT };
const untrusted = { trustProxy: false, salt: SALT };

test('hashIp returns 64 lowercase hex chars', () => {
  assert.match(hashIp('192.0.2.1', SALT), /^[0-9a-f]{64}$/);
});

test('hashIp is deterministic', () => {
  assert.equal(hashIp('192.0.2.1', SALT), hashIp('192.0.2.1', SALT));
});

test('hashIp changes with the salt and differs from an unsalted hash', () => {
  const h = hashIp('192.0.2.1', SALT);
  assert.notEqual(hashIp('192.0.2.1', 'another-salt'), h);
  assert.notEqual(h, createHash('sha256').update('192.0.2.1').digest('hex'));
});

test('hashIp output never contains the raw IP', () => {
  for (const ip of ['192.0.2.1', '2001:db8::1', 'unknown']) {
    assert.ok(!hashIp(ip, SALT).includes(ip));
  }
});

test('trusted proxy uses x-forwarded-for', () => {
  const h = new Headers({ 'x-forwarded-for': '192.0.2.1', 'x-real-ip': '198.51.100.9' });
  const out = clientIpHash(h, trusted);
  assert.equal(out, hashIp('192.0.2.1', SALT));
  assert.ok(!out.includes('192.0.2.1'));
});

test('x-forwarded-for with spaces and multiple entries uses the trimmed first', () => {
  const h = new Headers({ 'x-forwarded-for': '  192.0.2.1  ,10.0.0.1, 10.0.0.2' });
  assert.equal(clientIpHash(h, trusted), hashIp('192.0.2.1', SALT));
});

test('empty first x-forwarded-for entry falls back to x-real-ip', () => {
  const h = new Headers({ 'x-forwarded-for': ' ,10.0.0.1', 'x-real-ip': '198.51.100.9' });
  assert.equal(clientIpHash(h, trusted), hashIp('198.51.100.9', SALT));
});

test('untrusted proxy ignores x-forwarded-for', () => {
  const both = new Headers({ 'x-forwarded-for': '192.0.2.1', 'x-real-ip': '198.51.100.9' });
  assert.equal(clientIpHash(both, untrusted), hashIp('198.51.100.9', SALT));
  const xffOnly = new Headers({ 'x-forwarded-for': '192.0.2.1' });
  assert.equal(clientIpHash(xffOnly, untrusted), hashIp('unknown', SALT));
});

test('x-real-ip only is trimmed and used', () => {
  const h = new Headers({ 'x-real-ip': ' 198.51.100.9 ' });
  assert.equal(clientIpHash(h, trusted), hashIp('198.51.100.9', SALT));
  assert.equal(clientIpHash(h, untrusted), hashIp('198.51.100.9', SALT));
});

test('no headers gives the hash of unknown', () => {
  assert.equal(clientIpHash(new Headers(), trusted), hashIp('unknown', SALT));
  assert.equal(clientIpHash(new Headers(), untrusted), hashIp('unknown', SALT));
});
