import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const readme = () => readFileSync(join(root, "README.md"), "utf8");

function section(md, headingRe) {
  const lines = md.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s/.test(l) && headingRe.test(l));
  assert.ok(start >= 0, `README has a section heading matching ${headingRe}`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start, end).join("\n");
}

test("README documents every npm script with npm run <name>", () => {
  const md = readme();
  const names = ["dev", "build", "start", "lint", "typecheck", "test:unit", "test:acceptance", "test:e2e", "check:links", "hash-password"];
  for (const n of names) {
    assert.ok(md.includes(`npm run ${n}`), `README mentions npm run ${n}`);
  }
  assert.match(md, /npm test\b/, "README mentions npm test");
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  for (const n of Object.keys(pkg.scripts || {})) {
    if (n === "test") continue;
    assert.ok(md.includes(`npm run ${n}`), `README documents package.json script ${n}`);
  }
});

test("README has a CI section describing the workflow steps", () => {
  const ci = section(readme(), /\bCI\b/);
  assert.match(ci, /\.github\/workflows\/ci\.yml/);
  assert.match(ci, /lint/i);
  assert.match(ci, /typecheck/i);
  assert.match(ci, /unit/i);
  assert.match(ci, /acceptance/i);
  assert.match(ci, /build/i);
  assert.match(ci, /playwright/i);
  assert.match(ci, /gitleaks/i);
  assert.match(ci, /npm audit/);
  assert.match(ci, /lychee/i);
});

test("README has a Prerequisites section with Node, Playwright browsers and lychee", () => {
  const pre = section(readme(), /prerequisites/i);
  assert.match(pre, /node/i);
  assert.match(pre, /\b22\b/, "names Node 22 like CI");
  assert.match(pre, /npx playwright install/);
  assert.match(pre, /lychee/i);
  assert.match(pre, /check:links/);
});
