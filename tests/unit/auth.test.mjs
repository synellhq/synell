import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, scryptSync } from 'node:crypto';
import {
  SESSION_TTL_SECONDS,
  adminCookie,
  requireAdminWith,
  signSession,
  verifyPassword,
  verifySession,
} from '../../src/lib/auth.ts';

const SECRET = 'unit-session-secret-'.padEnd(48, 'z');
const PASSWORD = 'hunter2 but longer';
const SALT = Buffer.alloc(16, 3);
const KEY = scryptSync(PASSWORD, SALT, 64);
const HASH = `scrypt$${SALT.toString('base64url')}$${KEY.toString('base64url')}`;
const T0 = Date.parse('2026-12-09T08:00:00.000Z');
const IAT0 = Math.floor(T0 / 1000);
const TTL = SESSION_TTL_SECONDS;
const ORIGIN = 'https://synell.example';

function forge(payload, secret, raw) {
  const p = Buffer.from(raw ?? JSON.stringify(payload)).toString('base64url');
  return `${p}.${createHmac('sha256', secret).update(p).digest('base64url')}`;
}

function req(cookie) {
  return new Request(`${ORIGIN}/admin`, { headers: cookie === undefined ? {} : { cookie } });
}

const GOOD = { iat: IAT0, exp: IAT0 + TTL, role: 'admin', id: 'abcdefghijklmnopqrstuv' };

test('SESSION_TTL_SECONDS is 8 hours', () => {
  assert.equal(SESSION_TTL_SECONDS, 28800);
});

test('verifyPassword accepts the right password', () => {
  assert.equal(verifyPassword(PASSWORD, HASH), true);
});

test('verifyPassword rejects wrong passwords', () => {
  assert.equal(verifyPassword('nope', HASH), false);
  assert.equal(verifyPassword(PASSWORD.toUpperCase(), HASH), false);
  assert.equal(verifyPassword('', HASH), false);
});

test('verifyPassword rejects malformed hashes and inputs without throwing', () => {
  const salt = SALT.toString('base64url');
  const key = KEY.toString('base64url');
  const stored = [
    undefined, null, 1, {}, '', 'scrypt', 'scrypt$', `scrypt$${salt}`,
    `bcrypt$${salt}$${key}`, `scrypt$${salt}$${key}$x`, `scrypt$$${key}`, `scrypt$${salt}$`,
    'scrypt$!!!$???', `scrypt$${salt}$${KEY.subarray(0, 63).toString('base64url')}`,
    `scrypt$${salt}$${key}=`,
  ];
  for (const s of stored) {
    assert.equal(verifyPassword(PASSWORD, s), false, `stored=${String(s)}`);
  }
  for (const pw of [undefined, null, 5, {}, []]) {
    assert.equal(verifyPassword(pw, HASH), false, `password=${String(pw)}`);
  }
});

test('signSession produces a verifiable token with 8h lifetime', () => {
  const token = signSession(SECRET, T0);
  assert.equal(token.split('.').length, 2);
  const claims = verifySession(token, SECRET, T0);
  assert.deepEqual(Object.keys(claims).sort(), ['exp', 'iat', 'id', 'role']);
  assert.equal(claims.iat, IAT0);
  assert.equal(claims.exp, IAT0 + TTL);
  assert.equal(claims.role, 'admin');
  assert.ok(claims.id.length >= 16);
  assert.notEqual(signSession(SECRET, T0), token);
});

test('signSession refuses an empty or non-string secret', () => {
  assert.throws(() => signSession('', T0), TypeError);
  assert.throws(() => signSession(undefined, T0), TypeError);
});

test('verifySession expiry boundary', () => {
  const token = signSession(SECRET, T0);
  assert.ok(verifySession(token, SECRET, T0 + TTL * 1000 - 1));
  assert.ok(verifySession(token, SECRET, T0 + TTL * 1000 - 1000));
  assert.equal(verifySession(token, SECRET, T0 + TTL * 1000), null);
  assert.equal(verifySession(token, SECRET, T0 + TTL * 1000 + 1), null);
});

test('verifySession allows 60s of future iat skew but not more', () => {
  assert.ok(verifySession(forge({ ...GOOD, iat: IAT0 + 60, exp: IAT0 + 60 + TTL }, SECRET), SECRET, T0));
  assert.equal(verifySession(forge({ ...GOOD, iat: IAT0 + 61, exp: IAT0 + 61 + TTL }, SECRET), SECRET, T0), null);
});

test('verifySession rejects tampering, wrong secret and bad shapes', () => {
  const token = signSession(SECRET, T0);
  const [p, s] = token.split('.');
  const flipped = (s[0] === 'A' ? 'B' : 'A') + s.slice(1);
  const cases = {
    'tampered sig': `${p}.${flipped}`,
    'tampered payload': `${Buffer.from(JSON.stringify({ ...GOOD, exp: GOOD.exp + 60 })).toString('base64url')}.${s}`,
    'wrong secret': forge(GOOD, 'other-secret'),
    'trailing junk': `${token}x`,
    empty: '',
    'one segment': p,
    'three segments': `${token}.x`,
    'empty segments': '.',
    'not base64': '!!!.???',
    'role user': forge({ ...GOOD, role: 'user' }, SECRET),
    'missing iat': forge({ exp: GOOD.exp, role: 'admin', id: GOOD.id }, SECRET),
    'string exp': forge({ ...GOOD, exp: String(GOOD.exp) }, SECRET),
    'empty id': forge({ ...GOOD, id: '' }, SECRET),
    'lifetime too long': forge({ ...GOOD, exp: GOOD.iat + TTL + 1 }, SECRET),
    'non-positive lifetime': forge({ ...GOOD, exp: GOOD.iat }, SECRET),
    'not json': forge(null, SECRET, 'nope'),
    'json array': forge([GOOD], SECRET),
    'json null': forge(null, SECRET, 'null'),
    undefined,
    null: null,
    number: 7,
  };
  for (const [label, tok] of Object.entries(cases)) {
    assert.equal(verifySession(tok, SECRET, T0), null, label);
  }
  assert.ok(verifySession(forge(GOOD, SECRET), SECRET, T0));
  assert.equal(verifySession(forge(GOOD, ''), '', T0), null);
  assert.equal(verifySession(token, undefined, T0), null);
});

test('adminCookie per environment', () => {
  const prod = adminCookie('production');
  assert.deepEqual(prod, {
    name: '__Host-synell_admin',
    options: { httpOnly: true, secure: true, sameSite: 'strict', path: '/', maxAge: TTL },
  });
  for (const env of ['development', 'test']) {
    assert.deepEqual(adminCookie(env), {
      name: 'synell_admin',
      options: { httpOnly: true, secure: false, sameSite: 'strict', path: '/', maxAge: TTL },
    });
  }
});

test('requireAdminWith returns 404 when unconfigured', async () => {
  const token = signSession(SECRET, T0);
  for (const cfg of [
    { nodeEnv: 'test' },
    { secret: '', passwordHash: HASH, nodeEnv: 'test' },
    { secret: SECRET, passwordHash: '', nodeEnv: 'test' },
  ]) {
    const res = await requireAdminWith(req(`synell_admin=${token}`), cfg, T0);
    assert.ok(res instanceof Response);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Not found' });
  }
});

test('requireAdminWith returns 401 on missing, bad or expired cookies', async () => {
  const cfg = { secret: SECRET, passwordHash: HASH, nodeEnv: 'test' };
  const token = signSession(SECRET, T0);
  for (const cookie of [undefined, '', 'other=1', `synell_admin=${token}x`, `xsynell_admin=${token}`, `synell_admin_x=${token}`]) {
    const res = await requireAdminWith(req(cookie), cfg, T0);
    assert.ok(res instanceof Response, String(cookie));
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: 'Unauthorized' });
  }
  const expired = await requireAdminWith(req(`synell_admin=${token}`), cfg, T0 + TTL * 1000);
  assert.equal(expired.status, 401);
});

test('requireAdminWith returns claims for a valid cookie under the env-specific name', async () => {
  const token = signSession(SECRET, T0);
  const dev = await requireAdminWith(req(`a=1; synell_admin=${token}; b=2`), { secret: SECRET, passwordHash: HASH, nodeEnv: 'development' }, T0);
  assert.equal(dev.role, 'admin');
  const prodCfg = { secret: SECRET, passwordHash: HASH, nodeEnv: 'production' };
  const wrong = await requireAdminWith(req(`synell_admin=${token}`), prodCfg, T0);
  assert.equal(wrong.status, 401);
  const prod = await requireAdminWith(req(`__Host-synell_admin=${token}`), prodCfg, T0);
  assert.equal(prod.role, 'admin');
});
