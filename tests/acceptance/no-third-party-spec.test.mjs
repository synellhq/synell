import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const SPEC = "tests/e2e/no-third-party.spec.ts";

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

test("spec reads its routes from /sitemap.xml instead of a hardcoded list", () => {
  const src = stripComments(read(SPEC));
  assert.match(src, /from\s+["']@playwright\/test["']/, "uses @playwright/test");
  assert.match(src, /["'`]\/sitemap\.xml["'`]/, "fetches /sitemap.xml");
  assert.match(src, /<loc>|\bloc\b/, "parses <loc> entries");
  for (const p of ["/about", "/sources", "/privacy", "/terms", "/cookies"]) {
    assert.ok(!new RegExp(`["'\`]${p}["'\`]`).test(src), `${p} is not hardcoded`);
  }
});

test("spec runs with consent granted and denied via the consent cookie", () => {
  const src = stripComments(read(SPEC));
  assert.match(src, /["']granted["']/, "covers granted");
  assert.match(src, /["']denied["']/, "covers denied");
  assert.match(src, /synell_consent|CONSENT_COOKIE/, "sets the synell_consent cookie");
  assert.match(src, /addCookies/, "adds the cookie to the context");
});

test("spec records every request and fails on any non-site origin", () => {
  const src = stripComments(read(SPEC));
  assert.match(src, /\.on\(\s*["']request["']/, "listens with page.on('request')");
  assert.match(src, /new URL\(/, "parses request URLs");
  assert.match(src, /\.origin\b/, "compares origins");
  assert.match(src, /expect\(/, "asserts with expect");
});
