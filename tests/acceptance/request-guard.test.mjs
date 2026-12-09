import { test, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const ORIGIN = 'https://synell.example';
const PROD = { SITE_URL: 'https://synell.example', NODE_ENV: 'production' };
const POST_ONLY = { methods: ['POST'] };

afterEach(() => mock.restoreAll());

async function loadFile(rel, names) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  const mod = await import(pathToFileURL(p).href);
  for (const n of names) assert.equal(typeof mod[n], 'function', `${rel} exports ${n}`);
  return mod;
}
const guard = () => loadFile('src/lib/request-guard.ts', ['guardRequest']);

function mk({ method = 'POST', headers = {}, body = '{"email":"a@b.co"}', url = `${ORIGIN}/api/waitlist` } = {}) {
  const h = { 'content-type': 'application/json', origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'x-synell-request': '1', ...headers };
  for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
  const init = { method, headers: h };
  if (body !== null) init.body = body;
  if (body instanceof ReadableStream) init.duplex = 'half';
  return new Request(url, init);
}

function expectStatus(res, status, label) {
  assert.ok(res instanceof Response, `${label}: expected a Response`);
  assert.equal(res.status, status, label);
  for (const k of res.headers.keys()) assert.ok(!k.startsWith('access-control-'), `${label}: no ${k} header`);
}

test('success path returns ok and the parsed body, charset allowed', async () => {
  const { guardRequest } = await guard();
  const r = await guardRequest(mk(), POST_ONLY, PROD);
  assert.ok(!(r instanceof Response), 'success is not a Response');
  assert.equal(r.ok, true);
  assert.deepEqual(r.body, { email: 'a@b.co' });
  const r2 = await guardRequest(mk({ headers: { 'content-type': 'application/json; charset=utf-8', 'sec-fetch-site': null } }), POST_ONLY, PROD);
  assert.equal(r2.ok, true, 'charset param ok, absent Sec-Fetch-Site ok');
  const big = JSON.stringify({ pad: 'a'.repeat(7000) });
  assert.equal((await guardRequest(mk({ body: big }), POST_ONLY, PROD)).ok, true, 'under 8 KB ok');
});

test('405 for a method not on the list, OPTIONS included', async () => {
  const { guardRequest } = await guard();
  expectStatus(await guardRequest(mk({ method: 'PUT' }), POST_ONLY, PROD), 405, 'PUT');
  expectStatus(await guardRequest(mk({ method: 'OPTIONS', body: null, headers: { 'content-type': null, 'x-synell-request': null } }), POST_ONLY, PROD), 405, 'OPTIONS');
});

test('415 unless application/json', async () => {
  const { guardRequest } = await guard();
  for (const ct of ['multipart/form-data; boundary=x', 'application/octet-stream', 'text/plain', null]) {
    expectStatus(await guardRequest(mk({ headers: { 'content-type': ct } }), POST_ONLY, PROD), 415, String(ct));
  }
});

test('403 for wrong or missing origin, cross-site fetch, missing marker header', async () => {
  const { guardRequest } = await guard();
  expectStatus(await guardRequest(mk({ headers: { origin: 'https://evil.example' } }), POST_ONLY, PROD), 403, 'wrong origin');
  expectStatus(await guardRequest(mk({ headers: { origin: null } }), POST_ONLY, PROD), 403, 'missing origin');
  expectStatus(await guardRequest(mk({ headers: { 'sec-fetch-site': 'cross-site' } }), POST_ONLY, PROD), 403, 'cross-site');
  expectStatus(await guardRequest(mk({ headers: { 'sec-fetch-site': 'same-site' } }), POST_ONLY, PROD), 403, 'same-site');
  expectStatus(await guardRequest(mk({ headers: { 'x-synell-request': null } }), POST_ONLY, PROD), 403, 'missing X-Synell-Request');
  expectStatus(await guardRequest(mk({ headers: { 'x-synell-request': '0' } }), POST_ONLY, PROD), 403, 'X-Synell-Request 0');
});

test('dev same-host rule applies only in development', async () => {
  const { guardRequest } = await guard();
  const lan = 'http://192.168.1.5:3000';
  const req = () => mk({ url: `${lan}/api/waitlist`, headers: { origin: lan } });
  const dev = await guardRequest(req(), POST_ONLY, { SITE_URL: 'http://localhost:3000', NODE_ENV: 'development' });
  assert.equal(dev.ok, true, 'dev accepts same host');
  expectStatus(await guardRequest(req(), POST_ONLY, PROD), 403, 'production rejects non-SITE_URL host');
});

test('413 for a 9 KB body', async () => {
  const { guardRequest } = await guard();
  const body = JSON.stringify({ pad: 'a'.repeat(9 * 1024) });
  expectStatus(await guardRequest(mk({ body }), POST_ONLY, PROD), 413, '9 KB');
});

test('413 uses a streaming cap and stops reading early', async () => {
  const { guardRequest } = await guard();
  let pulls = 0;
  const chunk = new TextEncoder().encode('a'.repeat(1024));
  const stream = new ReadableStream({
    pull(c) {
      pulls++;
      if (pulls > 1024) c.close();
      else c.enqueue(chunk);
    },
  });
  expectStatus(await guardRequest(mk({ body: stream }), POST_ONLY, PROD), 413, 'stream');
  assert.ok(pulls < 64, `stopped reading early (pulled ${pulls} chunks)`);
});

test('postJson sets headers and turns 4xx JSON into a typed error', async () => {
  const mod = await loadFile('src/lib/client/post.ts', ['postJson', 'PostJsonError']);
  const calls = [];
  let next = () => Response.json({ ok: true }, { status: 200 });
  mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, init });
    return next();
  });
  assert.deepEqual(await mod.postJson('/api/waitlist', { email: 'a@b.co' }), { ok: true });
  const { url, init } = calls[0];
  assert.equal(url, '/api/waitlist');
  assert.equal(init.method, 'POST');
  const h = new Headers(init.headers);
  assert.match(h.get('content-type') ?? '', /^application\/json/);
  assert.equal(h.get('x-synell-request'), '1');
  assert.deepEqual(JSON.parse(init.body), { email: 'a@b.co' });

  next = () => Response.json({ error: 'Too many requests' }, { status: 429 });
  await assert.rejects(mod.postJson('/api/waitlist', {}), (err) => {
    assert.ok(err instanceof mod.PostJsonError, 'typed error');
    assert.equal(err.status, 429);
    assert.equal(err.message, 'Too many requests');
    return true;
  });
});

test('SECURITY.md has the CORS and file upload sections', () => {
  const doc = readFileSync(join(root, 'docs/SECURITY.md'), 'utf8');
  assert.match(doc, /^#+ CORS: same-origin only, no CORS headers\s*$/m);
  assert.match(doc, /^#+ File uploads: none\. All upload content types return 415\.\s*$/m);
});
