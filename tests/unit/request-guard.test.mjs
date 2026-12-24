import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardRequest, MAX_BODY_BYTES } from '../../src/lib/request-guard.ts';

const ORIGIN = 'https://synell.example';
const ENV = { SITE_URL: ORIGIN, NODE_ENV: 'production' };
const POST = { methods: ['POST'] };

function mk({ method = 'POST', headers = {}, body = '{"email":"a@b.co"}' } = {}) {
  const h = {
    'content-type': 'application/json',
    origin: ORIGIN,
    'sec-fetch-site': 'same-origin',
    'x-synell-request': '1',
    ...headers,
  };
  for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
  const init = { method, headers: h };
  if (body !== null) init.body = body;
  return new Request(`${ORIGIN}/api/waitlist`, init);
}

async function status(req) {
  const res = await guardRequest(req, POST, ENV);
  assert.ok(res instanceof Response, 'expected a rejection Response');
  for (const k of res.headers.keys()) assert.ok(!k.startsWith('access-control-'));
  assert.equal(typeof (await res.json()).error, 'string');
  return res.status;
}

test('MAX_BODY_BYTES is 8192', () => {
  assert.equal(MAX_BODY_BYTES, 8192);
});

test('success path parses the body and allows a charset param', async () => {
  const r = await guardRequest(
    mk({ headers: { 'content-type': 'application/json; charset=utf-8' } }),
    POST,
    ENV,
  );
  assert.deepEqual(r, { ok: true, body: { email: 'a@b.co' } });
});

test('wrong method gets 405 with Allow', async () => {
  const res = await guardRequest(mk({ method: 'PUT' }), POST, ENV);
  assert.equal(res.status, 405);
  assert.equal(res.headers.get('allow'), 'POST');
});

test('OPTIONS gets 405', async () => {
  assert.equal(await status(mk({ method: 'OPTIONS', body: null })), 405);
});

test('wrong origin gets 403', async () => {
  assert.equal(await status(mk({ headers: { origin: 'https://evil.example' } })), 403);
});

test('cross-site Sec-Fetch-Site gets 403', async () => {
  assert.equal(await status(mk({ headers: { 'sec-fetch-site': 'cross-site' } })), 403);
});

test('missing X-Synell-Request gets 403', async () => {
  assert.equal(await status(mk({ headers: { 'x-synell-request': null } })), 403);
});

test('multipart gets 415', async () => {
  assert.equal(
    await status(mk({ headers: { 'content-type': 'multipart/form-data; boundary=x' } })),
    415,
  );
});

test('octet-stream gets 415', async () => {
  assert.equal(await status(mk({ headers: { 'content-type': 'application/octet-stream' } })), 415);
});

test('9 KB body gets 413', async () => {
  const body = JSON.stringify({ pad: 'a'.repeat(9 * 1024) });
  assert.equal(await status(mk({ body })), 413);
});

test('empty or invalid JSON gets 400', async () => {
  assert.equal(await status(mk({ body: '' })), 400);
  assert.equal(await status(mk({ body: '{nope' })), 400);
});
