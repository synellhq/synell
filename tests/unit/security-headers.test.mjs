import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSecurityHeaders,
  generateNonce,
  httpsRedirectUrl,
} from '../../src/lib/security-headers.ts';

const NONCE = 'YWJjZGVmZ2hpamtsbW5vcA==';

test('prod headers: nonce CSP without unsafe-eval, HSTS present', () => {
  const h = buildSecurityHeaders({ nonce: NONCE, isProd: true });
  const csp = h['Content-Security-Policy'];
  assert.ok(csp.includes(`script-src 'self' 'nonce-${NONCE}' 'strict-dynamic';`));
  assert.ok(!csp.includes('unsafe-eval'));
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.ok(csp.endsWith('upgrade-insecure-requests'));
  assert.equal(h['Strict-Transport-Security'], 'max-age=63072000; includeSubDomains; preload');
  assert.equal(h['X-Content-Type-Options'], 'nosniff');
  assert.equal(h['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.equal(h['Permissions-Policy'], 'camera=(), microphone=(), geolocation=(), interest-cohort=()');
  assert.equal(h['Cross-Origin-Opener-Policy'], 'same-origin');
  assert.equal(h['Cross-Origin-Resource-Policy'], 'same-origin');
  assert.equal(h['X-Frame-Options'], 'DENY');
});

test('dev headers: unsafe-eval only in script-src, no HSTS, rest equal to prod', () => {
  const prod = buildSecurityHeaders({ nonce: NONCE, isProd: true });
  const dev = buildSecurityHeaders({ nonce: NONCE, isProd: false });
  assert.ok(dev['Content-Security-Policy'].includes("'unsafe-eval'"));
  assert.equal(
    dev['Content-Security-Policy'].replace(" 'unsafe-eval'", ''),
    prod['Content-Security-Policy']
  );
  assert.equal(dev['Strict-Transport-Security'], undefined);
  const prodRest = { ...prod };
  const devRest = { ...dev };
  delete prodRest['Strict-Transport-Security'];
  delete prodRest['Content-Security-Policy'];
  delete devRest['Content-Security-Policy'];
  assert.deepEqual(devRest, prodRest);
});

test('buildSecurityHeaders rejects unsafe nonces', () => {
  for (const bad of ['', "abc' 'unsafe-inline", 'abc;script-src *', 'a b', 'abc===']) {
    assert.throws(() => buildSecurityHeaders({ nonce: bad, isProd: true }));
  }
});

test('generateNonce is base64 and unique per call', () => {
  const seen = new Set();
  for (let i = 0; i < 50; i++) {
    const n = generateNonce();
    assert.match(n, /^[A-Za-z0-9+/]+={0,2}$/);
    assert.ok(n.length >= 16);
    seen.add(n);
  }
  assert.equal(seen.size, 50);
});

test('httpsRedirectUrl redirects http to https in prod', () => {
  const base = { host: 'synell.com', isProd: true };
  assert.equal(
    httpsRedirectUrl({ ...base, proto: 'http', pathname: '/a%20b', search: '?q=%3Cx%3E&y=1' }),
    'https://synell.com/a%20b?q=%3Cx%3E&y=1'
  );
  assert.equal(
    httpsRedirectUrl({ ...base, proto: 'http', pathname: '/', search: '' }),
    'https://synell.com/'
  );
  assert.equal(
    httpsRedirectUrl({ ...base, proto: 'http, https', pathname: '/p', search: '' }),
    'https://synell.com/p'
  );
});

test('httpsRedirectUrl returns null when no redirect is needed', () => {
  const base = { host: 'synell.com', pathname: '/', search: '', isProd: true };
  for (const proto of ['https', 'https,http', undefined, null, '']) {
    assert.equal(httpsRedirectUrl({ ...base, proto }), null);
  }
  assert.equal(httpsRedirectUrl({ ...base, proto: 'http', isProd: false }), null);
  assert.equal(httpsRedirectUrl({ ...base, proto: 'http', host: null }), null);
  assert.equal(httpsRedirectUrl({ ...base, proto: 'http', host: '' }), null);
});
