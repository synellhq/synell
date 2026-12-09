import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SITE_ROUTES, LIVE_ROUTES, canonicalUrl } from '../../src/lib/site.ts';

test('titles, descriptions and paths are unique', () => {
  assert.equal(SITE_ROUTES.length, 6);
  for (const key of ['title', 'description', 'path']) {
    const vals = SITE_ROUTES.map((r) => r[key]);
    assert.equal(new Set(vals).size, vals.length, `${key} unique`);
    for (const v of vals) assert.ok(v.trim().length > 0);
  }
});

test('descriptions are at most 155 chars (exactly 155 is allowed)', () => {
  for (const r of SITE_ROUTES) assert.ok(r.description.length <= 155, r.path);
  assert.ok('x'.repeat(155).length <= 155);
});

test('path shape', () => {
  for (const r of SITE_ROUTES) {
    assert.match(r.path, /^\//);
    if (r.path !== '/') assert.doesNotMatch(r.path, /\/$/);
  }
});

test('LIVE_ROUTES is /, /sources and /about', () => {
  assert.deepEqual(LIVE_ROUTES.map((r) => r.path), ['/', '/sources', '/about']);
});

test('canonicalUrl', () => {
  assert.equal(canonicalUrl('/', 'https://synell.example/'), 'https://synell.example/');
  assert.equal(canonicalUrl('/sources', 'https://x.example/app/'), 'https://x.example/app/sources');
  assert.equal(canonicalUrl('/', 'https://x.example/app'), 'https://x.example/app/');
  assert.equal(canonicalUrl('sources', 'http://localhost:3000'), 'http://localhost:3000/sources');
  assert.equal(canonicalUrl('/sources', 'https://synell.example//'), 'https://synell.example/sources');
});
