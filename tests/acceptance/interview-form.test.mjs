import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

const LIB = "src/lib/interview-form.ts";

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

function stripComments(src) {
  return src
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

function unescapeApos(src) {
  return src.replace(/&apos;|&#39;|&#x27;/g, "'");
}

let modPromise;
function load() {
  if (!modPromise) {
    modPromise = (async () => {
      const src = read(LIB);
      const ts = (await import("typescript")).default;
      const out = ts.transpileModule(src, {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      const dir = mkdtempSync(join(tmpdir(), "interview-form-test-"));
      tmpDirs.push(dir);
      const file = join(dir, "interview-form.mjs");
      writeFileSync(file, out);
      return import(pathToFileURL(file).href);
    })();
  }
  return modPromise;
}

const VALID = { name: "Sam", email: "sam@example.com", role: "parent", ageRange: "15-17" };

test("lib is pure TS with no imports and exports only the four runtime values", async () => {
  const src = read(LIB);
  assert.doesNotMatch(src, /^\s*import\s/m, "no imports");
  assert.doesNotMatch(src, /require\(/, "no require");
  assert.doesNotMatch(src, /react|jsx|document\.|window\./i, "no React or DOM");
  const mod = await load();
  assert.deepEqual(Object.keys(mod).sort(), ["AGE_RANGES", "ROLES", "ageLabel", "validateInterview"]);
});

test("ROLES and AGE_RANGES are exact", async () => {
  const mod = await load();
  assert.deepEqual([...mod.ROLES], ["parent", "teen", "adult"]);
  assert.deepEqual([...mod.AGE_RANGES], ["Under 12", "12-14", "15-17", "18-25", "Over 25"]);
});

test("ageLabel: 'Your age' for teen/adult, teen's age label for parent and unknown roles", async () => {
  const { ageLabel } = await load();
  assert.equal(ageLabel("teen"), "Your age");
  assert.equal(ageLabel("adult"), "Your age");
  assert.equal(ageLabel("parent"), "Your teen's age");
  assert.equal(ageLabel(""), "Your teen's age");
  assert.equal(ageLabel(undefined), "Your teen's age");
  assert.equal(ageLabel("doctor"), "Your teen's age");
});

test("validateInterview returns {} for valid input, for every role and age range", async () => {
  const { validateInterview, ROLES, AGE_RANGES } = await load();
  assert.deepEqual(validateInterview(VALID), {});
  for (const role of ROLES) {
    for (const ageRange of AGE_RANGES) {
      assert.deepEqual(validateInterview({ ...VALID, role, ageRange }), {}, `${role} ${ageRange}`);
    }
  }
});

function assertErr(errs, key, label) {
  assert.equal(typeof errs[key], "string", `${label}: ${key} error is a string`);
  assert.ok(errs[key].trim().length > 0, `${label}: ${key} error is non-empty`);
}

test("name: empty or whitespace-only is rejected, only the name error is set", async () => {
  const { validateInterview } = await load();
  for (const name of ["", "   ", undefined]) {
    const errs = validateInterview({ ...VALID, name });
    assertErr(errs, "name", JSON.stringify(name));
    assert.deepEqual(Object.keys(errs), ["name"]);
  }
});

test("email: empty and malformed addresses are rejected", async () => {
  const { validateInterview } = await load();
  for (const email of ["", "no-at", "a@b", "a b@c.com", "sam@example.com ", " sam@example.com", undefined]) {
    const errs = validateInterview({ ...VALID, email });
    assertErr(errs, "email", JSON.stringify(email));
    assert.deepEqual(Object.keys(errs), ["email"]);
  }
});

test("role and ageRange outside the allowed lists are rejected", async () => {
  const { validateInterview } = await load();
  for (const role of ["", undefined, null, "doctor", "Parent"]) {
    const errs = validateInterview({ ...VALID, role });
    assertErr(errs, "role", JSON.stringify(role));
    assert.deepEqual(Object.keys(errs), ["role"]);
  }
  for (const ageRange of ["", undefined, null, "12–14", "40"]) {
    const errs = validateInterview({ ...VALID, ageRange });
    assertErr(errs, "ageRange", JSON.stringify(ageRange));
    assert.deepEqual(Object.keys(errs), ["ageRange"]);
  }
});

test("non-object input does not throw and flags every field", async () => {
  const { validateInterview } = await load();
  for (const input of [null, undefined, "x", 42, {}]) {
    let errs;
    assert.doesNotThrow(() => {
      errs = validateInterview(input);
    }, `input ${String(input)}`);
    for (const key of ["name", "email", "role", "ageRange"]) assertErr(errs, key, String(input));
  }
});

test("InterviewForm is a client form using the lib, accessible errors, a status thank-you and no network or storage", () => {
  const src = stripComments(read("components/InterviewForm.tsx"));
  assert.match(src, /^\s*["']use client["']/, "client component");
  assert.match(src, /from\s+["'](?:@\/src\/lib\/interview-form|(?:\.\.\/)+src\/lib\/interview-form)["']/, "imports the lib");
  assert.match(src, /\bvalidateInterview\s*\(/, "calls validateInterview");
  assert.match(src, /\bageLabel\s*\(/, "age label comes from ageLabel");
  assert.match(src, /preventDefault\s*\(/, "prevents native submit");
  assert.match(src, /role=["{']*alert/, "inline errors use role=alert");
  assert.match(src, /aria-describedby/, "errors tied with aria-describedby");
  assert.match(src, /aria-invalid/, "fields set aria-invalid");
  assert.match(src, /role=["{']*status/, "thank-you uses role=status");
  const labels = (src.match(/htmlFor=/g) || []).length + (src.match(/<legend\b/g) || []).length;
  assert.ok(labels >= 4, `visible labels for four fields (found ${labels})`);
  assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|axios/, "no network or storage");
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, "no raw hex colours");
  assert.doesNotMatch(src, /\b(text|bg|border)-(red|blue|green|gray|grey|slate|zinc|neutral|violet|purple|indigo|black|white)\b/, "token colours only");
});

test("Interviews is a server Section id='interviews' with the heading, copy, exact note and the form", () => {
  const raw = read("components/Interviews.tsx");
  const src = stripComments(raw);
  assert.doesNotMatch(src, /^\s*["']use client["']/, "server component");
  assert.doesNotMatch(src, /\buse(State|Effect|Ref|Memo|Callback|Reducer)\s*\(/, "no hooks");
  assert.match(src, /import\s+Section\s+from\s+["'](?:@\/components\/Section|\.\/Section)["']/, "imports Section");
  assert.match(src, /<Section\b[^>]*\bid=["{']*interviews["'}]/, "Section id=interviews");
  assert.match(src, /import\s+InterviewForm\s+from\s+["'](?:@\/components\/InterviewForm|\.\/InterviewForm)["']/, "imports InterviewForm");
  assert.match(src, /<InterviewForm\b/, "renders the form");
  assert.doesNotMatch(src, /<h1\b/, "no h1");
  const h2s = src.match(/<h2\b[^>]*>[\s\S]*?<\/h2>/g) || [];
  assert.equal(h2s.length, 1, "exactly one h2");
  assert.match(h2s[0], />\s*Family interviews\s*</, "h2 reads 'Family interviews'");
  const text = unescapeApos(src);
  assert.ok(text.includes("Please don't share health details"), "exact note with a straight apostrophe");
  assert.match(text, /20-minute/, "mentions the 20-minute call");
  assert.match(text, /ADHD/, "mentions ADHD");
  assert.match(text, /parents/i, "mentions parents");
  assert.match(text, /teens/i, "mentions teens");
  assert.match(text, /young adults/i, "mentions young adults");
  assert.doesNotMatch(raw, /validated|proven|clinically|FDA|guarantee/i, "no validation claims");
});

test("app/page.tsx renders <Interviews /> after <ForParents /> with only <ByTheNumbers /> between", () => {
  const src = stripComments(read("app/page.tsx"));
  assert.match(src, /import\s+Interviews\s+from\s+["'](?:@\/|(?:\.\.\/)+)components\/Interviews["']/, "imports Interviews");
  const par = src.search(/<ForParents\b/);
  const iv = src.search(/<Interviews\b/);
  assert.ok(par >= 0, "ForParents still rendered");
  assert.ok(iv > par, "<Interviews /> comes after <ForParents />");
  const between = src.slice(par, iv).replace(/<ForParents\b[^>]*\/>/, "").replace(/<ByTheNumbers\b[^>]*\/>/, "").trim();
  assert.equal(between, "", "nothing but <ByTheNumbers /> between <ForParents /> and <Interviews />");
});
