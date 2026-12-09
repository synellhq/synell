import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const EMAIL_MSG = "Enter an email like name@example.com";

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

let modPromise;
function load() {
  if (!modPromise) {
    modPromise = (async () => {
      const p = join(root, "src/lib/validation.ts");
      assert.ok(existsSync(p), "src/lib/validation.ts should exist");
      const mod = await import(pathToFileURL(p).href);
      for (const n of ["parseWaitlist", "parseInterview", "parseEvent", "escapeHtml", "toCsvCell"]) {
        assert.equal(typeof mod[n], "function", `exports ${n}`);
      }
      return mod;
    })();
  }
  return modPromise;
}

const INTERVIEW = {
  name: "Ana López",
  email: "ana@example.com",
  role: "parent",
  ageRange: "12-14",
  consentToContact: true,
  company: "",
};

test("validation.ts has no runtime dependencies", () => {
  const src = read("src/lib/validation.ts");
  assert.doesNotMatch(src, /^\s*import\s+(?!type\b)/m, "no runtime imports");
  assert.doesNotMatch(src, /require\(/);
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.dependencies?.zod, undefined, "no zod dependency");
});

test("valid waitlist and interview inputs pass with cleaned data", async () => {
  const { parseWaitlist, parseInterview } = await load();
  const w = parseWaitlist({ email: "  Ana@Example.COM " });
  assert.equal(w.ok, true, JSON.stringify(w));
  assert.equal(w.data.email, "ana@example.com");
  for (const role of ["parent", "teen", "adult", "clinician"]) {
    assert.equal(parseWaitlist({ email: "a@example.com", role, company: "" }).ok, true, role);
  }
  const i = parseInterview(INTERVIEW);
  assert.equal(i.ok, true, JSON.stringify(i));
  assert.equal(i.data.name, "Ana López");
  assert.equal(i.data.email, "ana@example.com");
  assert.equal(i.data.consentToContact, true);
  for (const ageRange of ["under-12", "12-14", "15-17", "18-25", "over-25"]) {
    assert.equal(parseInterview({ ...INTERVIEW, ageRange }).ok, true, ageRange);
  }
  for (const name of ["Mary-Jane O'Neil", "Zoë Ångström", "a".repeat(80)]) {
    assert.equal(parseInterview({ ...INTERVIEW, name }).ok, true, name);
  }
  assert.equal(parseWaitlist({ email: "o'brien@example.co.uk" }).ok, true);
});

test("each bad field gets its own human message", async () => {
  const { parseInterview, parseWaitlist } = await load();
  const r = parseInterview({
    name: "",
    email: "not-an-email",
    role: "clinician",
    ageRange: "13",
    consentToContact: false,
  });
  assert.equal(r.ok, false);
  for (const k of ["name", "email", "role", "ageRange", "consentToContact"]) {
    assert.equal(typeof r.fieldErrors[k], "string", `fieldErrors.${k}`);
    assert.ok(r.fieldErrors[k].length > 0);
  }
  assert.equal(r.fieldErrors.email, EMAIL_MSG);
  for (const email of ["a@b", "", 42, "a".repeat(250) + "@x.com"]) {
    const e = parseWaitlist({ email });
    assert.equal(e.ok, false, `email ${JSON.stringify(email)} rejected`);
    assert.equal(e.fieldErrors.email, EMAIL_MSG);
  }
  const missing = parseWaitlist({});
  assert.equal(missing.ok, false);
  assert.equal(missing.fieldErrors.email, EMAIL_MSG);
  const long = parseInterview({ ...INTERVIEW, name: "a".repeat(81) });
  assert.equal(long.ok, false);
  assert.ok(long.fieldErrors.name);
  assert.equal(parseInterview({ ...INTERVIEW, consentToContact: "true" }).ok, false);
  assert.equal(parseWaitlist({ email: "a@example.com", role: "doctor" }).ok, false);
  for (const bad of [null, "a@example.com", [], 7]) {
    const b = parseWaitlist(bad);
    assert.equal(b.ok, false, `input ${JSON.stringify(bad)} rejected without throwing`);
    assert.ok(b.fieldErrors._form, "non-object input reported under _form");
  }
});

test("XSS payloads and URLs are rejected in names and emails", async () => {
  const { parseInterview, parseWaitlist } = await load();
  for (const name of [
    "<script>alert(1)</script>",
    '"><img src=x onerror=alert(1)>',
    "javascript:alert(1)",
    "http://evil.com",
    "www.evil.com",
    "visit evil.com",
  ]) {
    const r = parseInterview({ ...INTERVIEW, name });
    assert.equal(r.ok, false, `name ${name} rejected`);
    assert.ok(r.fieldErrors.name, `name error for ${name}`);
  }
  for (const email of ['"><img src=x onerror=alert(1)>@x.com', "<script>@x.com", "javascript:alert(1)"]) {
    assert.equal(parseWaitlist({ email }).ok, false, `email ${email} rejected`);
  }
});

test("SQL-ish names are stored verbatim", async () => {
  const { parseInterview } = await load();
  const name = "Robert'); DROP TABLE students;--";
  const r = parseInterview({ ...INTERVIEW, name });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.name, name);
});

test("cleaning: NFC, zero-width, RTL override and control chars stripped, whitespace collapsed", async () => {
  const { parseInterview, parseWaitlist } = await load();
  const r = parseInterview({ ...INTERVIEW, name: "  Ana​   Lo‮pez\u0007 " });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.name, "Ana Lopez");
  const n = parseInterview({ ...INTERVIEW, name: "José" });
  assert.equal(n.ok, true);
  assert.equal(n.data.name, "José");
  const e = parseWaitlist({ email: "﻿ana‍@Example.com⁦" });
  assert.equal(e.ok, true, JSON.stringify(e));
  assert.equal(e.data.email, "ana@example.com");
});

test("honeypot filled and unknown keys are rejected", async () => {
  const { parseWaitlist, parseInterview } = await load();
  assert.equal(parseWaitlist({ email: "a@example.com", company: "Acme" }).ok, false);
  assert.equal(parseInterview({ ...INTERVIEW, company: "Acme Inc" }).ok, false);
  const u = parseWaitlist({ email: "a@example.com", isAdmin: true });
  assert.equal(u.ok, false);
  assert.ok(u.fieldErrors._form, "unknown key reported under _form");
  assert.equal(parseInterview({ ...INTERVIEW, notes: "free text" }).ok, false, "no free-text fields");
});

test("parseEvent accepts a type enum and a site path only", async () => {
  const { parseEvent } = await load();
  assert.equal(parseEvent({ type: "page_view", path: "/" }).ok, true);
  assert.equal(parseEvent({ type: "cta_click", path: "/for-parents" }).ok, true);
  assert.equal(parseEvent({ type: "hack", path: "/" }).ok, false);
  for (const path of ["https://evil.com", "//evil.com", "javascript:alert(1)", "/<script>"]) {
    assert.equal(parseEvent({ type: "page_view", path }).ok, false, `path ${path}`);
  }
  assert.equal(parseEvent({ type: "page_view", path: "/", extra: 1 }).ok, false);
});

test("escapeHtml escapes the five HTML-significant characters", async () => {
  const { escapeHtml } = await load();
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  assert.equal(escapeHtml("plain"), "plain");
});

test("toCsvCell neutralises formula cells and quotes everything", async () => {
  const { toCsvCell } = await load();
  assert.equal(toCsvCell("plain"), '"plain"');
  assert.equal(toCsvCell("=1+1"), `"'=1+1"`);
  assert.equal(toCsvCell("+1"), `"'+1"`);
  assert.equal(toCsvCell("-5"), `"'-5"`);
  assert.equal(toCsvCell("@SUM(A1)"), `"'@SUM(A1)"`);
  assert.equal(toCsvCell("\tx"), `"'\tx"`);
  assert.equal(toCsvCell("\rx"), `"'\rx"`);
  assert.equal(toCsvCell('He said "hi"'), '"He said ""hi"""');
  assert.equal(toCsvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(toCsvCell(null), "");
  assert.equal(toCsvCell(undefined), "");
});

test("docs/SECURITY.md documents the no-SQL-strings rule", () => {
  const doc = read("docs/SECURITY.md");
  assert.match(doc, /SQL/);
  assert.match(doc, /parameteri[sz]ed/i);
  assert.match(doc, /Supabase/);
  assert.match(doc, /validation\.ts/);
  assert.match(doc, /escapeHtml/);
  assert.match(doc, /toCsvCell/);
});
