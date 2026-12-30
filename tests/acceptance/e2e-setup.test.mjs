import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const pkg = () => JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

test("package.json has the test:e2e script", () => {
  assert.equal((pkg().scripts || {})["test:e2e"], "playwright test");
});

test("both e2e devDependencies are pinned to exact versions the mirror has", () => {
  const dev = pkg().devDependencies || {};
  const pw = String(dev["@playwright/test"] || "");
  const axe = String(dev["@axe-core/playwright"] || "");
  assert.match(pw, /^1\.\d+\.\d+$/, "@playwright/test is an exact 1.x pin (no ^ or ~; a caret resolves to the missing 1.65.2)");
  assert.match(axe, /^4\.\d+\.\d+$/, "@axe-core/playwright is an exact 4.x pin");
  assert.ok(Number(pw.split(".")[1]) < 65, "@playwright/test is below 1.65");
  const deps = pkg().dependencies || {};
  assert.ok(!deps["@playwright/test"] && !deps["@axe-core/playwright"], "not runtime dependencies");
});

test("playwright.config.ts exists", () => {
  assert.ok(existsSync(join(root, "playwright.config.ts")), "playwright.config.ts should exist");
});

test("tests/e2e has at least one spec so playwright test finds tests", () => {
  const dir = join(root, "tests", "e2e");
  assert.ok(existsSync(dir), "tests/e2e should exist");
  const specs = readdirSync(dir).filter((f) => /\.spec\.ts$/.test(f));
  assert.ok(specs.length >= 1, "at least one .spec.ts in tests/e2e");
});

test(".gitignore ignores Playwright output", () => {
  const lines = readFileSync(join(root, ".gitignore"), "utf8").split(/\r?\n/).map((l) => l.trim().replace(/^\//, "").replace(/\/$/, ""));
  for (const entry of ["playwright-report", "test-results"]) {
    assert.ok(lines.includes(entry), `.gitignore has ${entry}/`);
  }
});

test("README no longer says test:e2e is undefined or planned", () => {
  const md = readFileSync(join(root, "README.md"), "utf8");
  const lines = md.split(/\r?\n/).filter((l) => l.includes("test:e2e"));
  assert.ok(lines.length >= 1, "README mentions test:e2e");
  for (const l of lines) {
    assert.doesNotMatch(l, /not yet defined|not defined yet|\bplanned\b/i, `stale test:e2e note: ${l}`);
  }
  assert.ok(lines.some((l) => /build/.test(l)), "README says a build is needed before test:e2e");
});
