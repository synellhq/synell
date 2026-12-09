import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

test("next.config.ts drops static export and sets the hardened options", () => {
  const src = stripComments(read("next.config.ts"));
  assert.doesNotMatch(src, /output\s*:\s*["']export["']/, "no output: export");
  assert.doesNotMatch(src, /unoptimized/, "images.unoptimized removed");
  assert.match(src, /poweredByHeader\s*:\s*false\b/);
  assert.match(src, /reactStrictMode\s*:\s*true\b/);
  assert.match(src, /productionBrowserSourceMaps\s*:\s*false\b/);
});

test("README describes a server build with no out/ or static export", () => {
  const src = read("README.md");
  assert.doesNotMatch(src, /\bout\//i, "README must not mention out/");
  assert.doesNotMatch(src, /static export/i, "README must not mention static export");
  assert.ok(src.includes("npm run build"), "README mentions npm run build");
  assert.ok(src.includes("next start"), "README mentions next start");
});

test("scaffold test no longer asserts static export", () => {
  const src = read("tests/acceptance/scaffold.test.mjs");
  assert.doesNotMatch(src, /uses static export/);
  assert.match(src, /poweredByHeader/);
  assert.match(src, /reactStrictMode/);
  assert.match(src, /productionBrowserSourceMaps/);
});
