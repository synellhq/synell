import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const LIB = "src/lib/form-submit.ts";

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

function text(src) {
  return src.replace(/&apos;|&#39;|&#x27;|[‘’]/g, "'").replace(/\s+/g, " ");
}

async function loadLib() {
  const p = join(root, LIB);
  assert.ok(existsSync(p), `${LIB} should exist`);
  const mod = await import(pathToFileURL(p).href);
  assert.equal(typeof mod.mapSubmitError, "function", "exports mapSubmitError");
  assert.equal(typeof mod.firstInvalid, "function", "exports firstInvalid");
  return mod;
}

const SERVER_429 = "Too many requests. Try again in a few minutes.";

function oneLine(s, label) {
  assert.equal(typeof s, "string", `${label}: formError is a string`);
  assert.ok(s.trim().length > 0, `${label}: formError is non-empty`);
  assert.ok(!/\n/.test(s), `${label}: formError is one line`);
}

test("form-submit lib is pure TS with no imports, React or DOM", () => {
  const src = read(LIB);
  assert.doesNotMatch(src, /^\s*import\s/m, "no imports");
  assert.doesNotMatch(src, /\breact\b|document\.|window\.|localStorage/i, "no React or DOM");
});

test("400: fieldErrors keeps only string messages; no usable fields gives one form-level line", async () => {
  const { mapSubmitError } = await loadLib();
  const r = mapSubmitError({ status: 400, data: { error: "Invalid input", fieldErrors: { email: "Enter a valid email", name: 5, role: "Choose one" } } });
  assert.deepEqual(r.fieldErrors, { email: "Enter a valid email", role: "Choose one" });
  assert.equal(r.formError, "");
  for (const data of [null, { error: "Invalid input" }, { fieldErrors: {} }, "oops"]) {
    const e = mapSubmitError({ status: 400, data });
    assert.deepEqual(e.fieldErrors, {}, `data ${JSON.stringify(data)}`);
    oneLine(e.formError, `400 ${JSON.stringify(data)}`);
  }
});

test("429 shows the server's message; without one it still shows one line", async () => {
  const { mapSubmitError } = await loadLib();
  const r = mapSubmitError({ status: 429, data: { error: SERVER_429 } });
  assert.deepEqual(r.fieldErrors, {});
  assert.equal(r.formError, SERVER_429);
  oneLine(mapSubmitError({ status: 429, data: null }).formError, "429 no data");
});

test("500 and network failures give one generic line and never echo server internals", async () => {
  const { mapSubmitError } = await loadLib();
  const r500 = mapSubmitError({ status: 500, data: { error: "boom db-secret-123" } });
  assert.deepEqual(r500.fieldErrors, {});
  oneLine(r500.formError, "500");
  assert.ok(!r500.formError.includes("boom"), "500 message is generic");
  const net = mapSubmitError(null);
  assert.deepEqual(net.fieldErrors, {});
  oneLine(net.formError, "network");
});

test("firstInvalid returns the first field in DOM order with a message", async () => {
  const { firstInvalid } = await loadLib();
  const order = ["name", "email", "role", "ageRange", "consentToContact"];
  assert.equal(firstInvalid(order, { role: "x", email: "y" }), "email");
  assert.equal(firstInvalid(order, { consentToContact: "tick" }), "consentToContact");
  assert.equal(firstInvalid(order, {}), null);
  assert.equal(firstInvalid(order, { name: "" }), null, "empty messages are ignored");
  assert.equal(firstInvalid(order, { company: "x" }), null, "keys outside the order are ignored");
});

function inputs(src) {
  return src.match(/<input\b[\s\S]*?\/>/g) || [];
}

function assertHoneypot(src, label) {
  const hp = inputs(src).find((t) => /company/.test(t));
  assert.ok(hp, `${label} has a company honeypot input`);
  assert.match(hp, /aria-hidden/, `${label} honeypot is aria-hidden`);
  assert.match(hp, /tabIndex=(?:\{\s*-1\s*\}|["']-1["'])/, `${label} honeypot has tabIndex -1`);
  assert.match(hp, /autoComplete=["']off["']/, `${label} honeypot has autoComplete off`);
}

test("WaitlistForm: source prop, no localStorage, honeypot, pending label, focus, aria-live thank-you", () => {
  const src = stripComments(read("components/WaitlistForm.tsx"));
  assert.match(src, /["']hero["']\s*\|\s*["']final["']|["']final["']\s*\|\s*["']hero["']/, "source prop typed 'hero' | 'final'");
  assert.match(src, /\bsource\b/, "uses the source prop");
  assert.doesNotMatch(src, /localStorage|sessionStorage/, "old localStorage flag removed");
  assert.match(src, /from\s+["'](?:@\/src\/lib\/form-submit|(?:\.\.\/)+src\/lib\/form-submit)["']/, "imports the form-submit lib");
  assert.match(src, /\bmapSubmitError\s*\(/, "maps errors with mapSubmitError");
  assert.match(src, /\.focus\s*\(/, "moves focus to the invalid field");
  assert.match(src, /Joining(?:…|&hellip;|\.\.\.)/, "pending label 'Joining…'");
  assertHoneypot(src, "WaitlistForm");
  assert.match(src, /aria-live=["{']*polite/, "thank-you announced with aria-live=polite");
  assert.ok(text(src).includes("You're on the list. We'll email you once when Synell opens."), "exact thank-you copy");
});

test("InterviewForm: lib mapping, focus, honeypot, 'Sending…', required contact checkbox, aria-live thank-you", () => {
  const src = stripComments(read("components/InterviewForm.tsx"));
  assert.match(src, /from\s+["'](?:@\/src\/lib\/form-submit|(?:\.\.\/)+src\/lib\/form-submit)["']/, "imports the form-submit lib");
  assert.match(src, /\bmapSubmitError\s*\(/, "maps errors with mapSubmitError");
  assert.match(src, /\bfirstInvalid\s*\(/, "finds the first invalid field");
  assert.match(src, /\.focus\s*\(/, "moves focus to the first invalid field");
  assert.match(src, /Sending(?:…|&hellip;|\.\.\.)/, "pending label 'Sending…'");
  assertHoneypot(src, "InterviewForm");
  assert.ok(text(src).includes("You can email me to set up a call"), "consent label copy");
  const box = inputs(src).find((t) => /type=["']checkbox["']/.test(t));
  assert.ok(box, "has a checkbox");
  assert.match(box, /\brequired\b|aria-required/, "the contact checkbox is required");
  assert.match(src, /aria-live=["{']*polite/, "thank-you announced with aria-live=polite");
  assert.doesNotMatch(src, /localStorage|sessionStorage/);
});

test("Hero renders the shared WaitlistForm with source='hero'", () => {
  const hero = stripComments(read("components/Hero.tsx"));
  assert.match(hero, /<WaitlistForm\b[^>]*\bsource=(?:["']hero["']|\{\s*["']hero["']\s*\})/, "source='hero'");
});
