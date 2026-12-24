import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FACTS, FACT_IDS, validateFacts } from '../../src/lib/facts.ts';

// Clearly fake fixtures, not facts.
function fx(id, extra = {}) {
  return {
    id,
    text: 'Fake text.',
    label: 'Fake',
    citation: 'Fake citation.',
    url: 'https://example.org/a',
    year: 2000,
    use: 'Fake use.',
    ...extra,
  };
}

test('accepts a valid fixture', () => {
  assert.deepEqual(validateFacts([fx('F1'), fx('F2')]), []);
});

test('rejects missing or empty text', () => {
  assert.ok(validateFacts([fx('F1', { text: '' })]).length > 0);
  const f = fx('F1');
  delete f.text;
  assert.ok(validateFacts([f]).some((p) => p.includes('F1')));
});

test('rejects an http URL', () => {
  assert.ok(validateFacts([fx('F1', { url: 'http://example.org/a' })]).length > 0);
});

test('rejects a missing year', () => {
  const f = fx('F1');
  delete f.year;
  assert.ok(validateFacts([f]).length > 0);
});

test('rejects an empty label', () => {
  assert.ok(validateFacts([fx('F1', { label: ' ' })]).length > 0);
});

test('rejects duplicate ids and non-objects', () => {
  assert.ok(validateFacts([fx('F1'), fx('F1')]).some((p) => /duplicate/.test(p)));
  assert.ok(validateFacts([null]).length > 0);
});

test('accepts a valid figure', () => {
  assert.deepEqual(validateFacts([fx('F1', { figure: '12%' })]), []);
});

test('rejects a blank or non-string figure', () => {
  assert.ok(validateFacts([fx('F1', { figure: '  ' })]).length > 0);
  assert.ok(validateFacts([fx('F1', { figure: 42 })]).length > 0);
});

test('shipped FACTS are valid and FACT_IDS has 14 unique entries', () => {
  assert.deepEqual(validateFacts(FACTS), []);
  assert.equal(FACT_IDS.length, 14);
  assert.equal(new Set(FACT_IDS).size, 14);
});
