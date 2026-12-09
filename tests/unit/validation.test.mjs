import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseWaitlist,
  parseInterview,
  parseEvent,
  escapeHtml,
  toCsvCell,
} from '../../src/lib/validation.ts';

const cp = (n) => String.fromCodePoint(n);
const EMAIL_MSG = 'Enter an email like name@example.com';
const BASE = {
  name: 'Ana Lopez',
  email: 'ana@example.com',
  role: 'teen',
  ageRange: '15-17',
  consentToContact: true,
};

test('valid waitlist input is cleaned and lowercased', () => {
  const r = parseWaitlist({ email: '  Ana@Example.COM ', role: 'clinician', company: '' });
  assert.equal(r.ok, true);
  assert.equal(r.data.email, 'ana@example.com');
  assert.equal(r.data.role, 'clinician');
  assert.equal(parseWaitlist({ email: "o'brien@example.co.uk" }).ok, true);
});

test('valid interview input passes', () => {
  const r = parseInterview(BASE);
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, BASE);
});

test('each interview field error is reported', () => {
  const r = parseInterview({ name: 42, email: 'nope', role: 'clinician', ageRange: '13', consentToContact: 'true' });
  assert.equal(r.ok, false);
  assert.equal(r.fieldErrors.name, 'Enter your name');
  assert.equal(r.fieldErrors.email, EMAIL_MSG);
  assert.ok(r.fieldErrors.role);
  assert.ok(r.fieldErrors.ageRange);
  assert.ok(r.fieldErrors.consentToContact);
  const long = parseInterview({ ...BASE, name: 'a'.repeat(81) });
  assert.equal(long.fieldErrors.name, 'Keep your name under 80 characters');
});

test('email failures all use the same message', () => {
  for (const email of [undefined, 42, '', 'a@b', 'a b@x.com', 'a'.repeat(250) + '@x.com']) {
    const r = parseWaitlist(email === undefined ? {} : { email });
    assert.equal(r.ok, false);
    assert.equal(r.fieldErrors.email, EMAIL_MSG);
  }
});

test('XSS payloads are rejected', () => {
  for (const name of ['<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', 'javascript:alert(1)', 'see evil.com']) {
    const r = parseInterview({ ...BASE, name });
    assert.equal(r.ok, false, name);
    assert.equal(r.fieldErrors.name, 'Use letters only, no links or symbols like < >');
  }
  assert.equal(parseWaitlist({ email: '<script>@x.com' }).ok, false);
});

test('SQL-ish names are kept verbatim', () => {
  const name = "Robert'); DROP TABLE students;--";
  const r = parseInterview({ ...BASE, name });
  assert.equal(r.ok, true);
  assert.equal(r.data.name, name);
});

test('zero-width, bidi and control characters are stripped', () => {
  const name = `${cp(0x200b)}Ana${cp(0x202e)}\tLo${cp(0x2066)}pez\u0000${cp(0xfeff)}`;
  const r = parseInterview({ ...BASE, name });
  assert.equal(r.ok, true);
  assert.equal(r.data.name, 'Ana Lopez');
  const nfc = parseInterview({ ...BASE, name: `Jose${cp(0x301)}` });
  assert.equal(nfc.data.name, `Jos${cp(0xe9)}`);
});

test('filled honeypot and unknown keys fail', () => {
  const h = parseWaitlist({ email: 'a@example.com', company: 'Acme' });
  assert.equal(h.ok, false);
  assert.ok(h.fieldErrors.company);
  const u = parseWaitlist({ email: 'a@example.com', isAdmin: true });
  assert.equal(u.fieldErrors._form, 'Unexpected field: isAdmin');
  for (const bad of [null, 'x', [], 1]) {
    assert.ok(parseInterview(bad).fieldErrors._form);
  }
});

test('parseEvent validates type and path', () => {
  assert.deepEqual(parseEvent({ type: 'cta_click', path: ' /a/b ' }), {
    ok: true,
    data: { type: 'cta_click', path: '/a/b' },
  });
  assert.equal(parseEvent({ type: 'page_view', path: '//evil.com' }).ok, false);
  assert.equal(parseEvent({ type: 'page_view', path: '/' + 'a'.repeat(512) }).ok, false);
  assert.equal(parseEvent({ type: 'click', path: '/' }).ok, false);
});

test('escapeHtml and toCsvCell', () => {
  assert.equal(escapeHtml(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
  assert.equal(toCsvCell('=1+1'), `"'=1+1"`);
  assert.equal(toCsvCell('a"b'), '"a""b"');
  assert.equal(toCsvCell(5), '"5"');
  assert.equal(toCsvCell(null), '');
  assert.equal(toCsvCell(undefined), '');
});
