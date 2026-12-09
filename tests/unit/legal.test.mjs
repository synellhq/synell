import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  contactEmail,
  DEFAULT_CONTACT_EMAIL,
  LEGAL_LAST_UPDATED,
  PRIVACY_SECTIONS,
  slugify,
  toSections,
} from '../../src/lib/legal.ts';

test('contactEmail falls back to the default for missing or invalid values', () => {
  assert.equal(DEFAULT_CONTACT_EMAIL, 'privacy@synell.example');
  for (const v of [undefined, null, '', '   ', 'not-an-email', 'a@b', 'a b@c.example', 'x@y.z']) {
    assert.equal(contactEmail(v), DEFAULT_CONTACT_EMAIL, JSON.stringify(v));
  }
});

test('contactEmail trims and returns valid addresses', () => {
  assert.equal(contactEmail('  hi@x.example '), 'hi@x.example');
  assert.equal(contactEmail('team@synell.co'), 'team@synell.co');
});

test('LEGAL_LAST_UPDATED is an ISO date', () => {
  assert.match(LEGAL_LAST_UPDATED, /^\d{4}-\d{2}-\d{2}$/);
});

test('slugify keeps [a-z0-9-] only', () => {
  assert.equal(slugify("What we don't do"), 'what-we-dont-do');
  assert.equal(slugify('Who we are'), 'who-we-are');
  assert.equal(slugify('  Hello, World!  '), 'hello-world');
});

test('toSections makes duplicate ids unique', () => {
  assert.deepEqual(
    toSections(['A b', 'A b', 'A-b']).map((s) => s.id),
    ['a-b', 'a-b-2', 'a-b-3'],
  );
});

test('PRIVACY_SECTIONS has 13 unique slug ids', () => {
  assert.equal(PRIVACY_SECTIONS.length, 13);
  const ids = PRIVACY_SECTIONS.map((s) => s.id);
  for (const id of ids) assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids[0], 'who-we-are');
  assert.equal(ids[2], 'what-we-dont-do');
});

test('TERMS_SECTIONS has 12 and COOKIE_SECTIONS has 6 unique slug ids', async () => {
  const { TERMS_SECTIONS, COOKIE_SECTIONS } = await import('../../src/lib/legal.ts');
  for (const [list, n] of [
    [TERMS_SECTIONS, 12],
    [COOKIE_SECTIONS, 6],
  ]) {
    assert.equal(list.length, n);
    const ids = list.map((s) => s.id);
    for (const id of ids) assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.equal(new Set(ids).size, ids.length);
  }
});
