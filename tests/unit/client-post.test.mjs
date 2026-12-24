import { test, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { postJson, PostJsonError } from '../../src/lib/client/post.ts';

afterEach(() => mock.restoreAll());

test('postJson sends JSON with the marker header and returns the parsed body', async () => {
  const fetchMock = mock.method(globalThis, 'fetch', async () => Response.json({ ok: true }));
  const out = await postJson('/api/waitlist', { email: 'a@b.co' });
  assert.deepEqual(out, { ok: true });
  assert.equal(fetchMock.mock.callCount(), 1);
  const [url, init] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, '/api/waitlist');
  assert.equal(init.method, 'POST');
  assert.equal(init.credentials, 'same-origin');
  const h = new Headers(init.headers);
  assert.equal(h.get('content-type'), 'application/json');
  assert.equal(h.get('x-synell-request'), '1');
  assert.equal(init.body, '{"email":"a@b.co"}');
});

test('postJson returns null for an empty 2xx body', async () => {
  mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  assert.equal(await postJson('/api/x', {}), null);
});

test('postJson throws PostJsonError with the server message on 4xx', async () => {
  mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: 'Invalid email' }, { status: 400 }),
  );
  await assert.rejects(postJson('/api/x', {}), (err) => {
    assert.ok(err instanceof PostJsonError);
    assert.equal(err.name, 'PostJsonError');
    assert.equal(err.status, 400);
    assert.equal(err.message, 'Invalid email');
    assert.deepEqual(err.data, { error: 'Invalid email' });
    return true;
  });
});

test('postJson uses a generic message when the error body is not JSON', async () => {
  mock.method(globalThis, 'fetch', async () => new Response('oops', { status: 500 }));
  await assert.rejects(postJson('/api/x', {}), (err) => {
    assert.ok(err instanceof PostJsonError);
    assert.equal(err.status, 500);
    assert.equal(err.message, 'Request failed with status 500');
    return true;
  });
});
