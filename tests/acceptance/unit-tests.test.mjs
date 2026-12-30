import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const unitRel = "tests/unit/chart.test.mjs";
const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

function pkg() {
  return JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
}

function childEnv() {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_OPTIONS;
  return env;
}

function runNodeTest(cwd, file) {
  return spawnSync(process.execPath, ["--test", "--test-reporter=tap", file], { cwd, env: childEnv(), encoding: "utf8", timeout: 120_000 });
}

function sandbox(chartSrc) {
  const dir = mkdtempSync(join(tmpdir(), "unit-chart-"));
  tmpDirs.push(dir);
  mkdirSync(join(dir, "tests", "unit"), { recursive: true });
  mkdirSync(join(dir, "src", "lib"), { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "sandbox", private: true }));
  writeFileSync(join(dir, "src", "lib", "chart.ts"), chartSrc);
  writeFileSync(join(dir, unitRel), readFileSync(join(root, unitRel), "utf8"));
  return dir;
}

test("package.json has test:unit and npm test runs unit then acceptance", () => {
  const s = pkg().scripts || {};
  assert.equal(s["test:unit"], "node --test 'tests/unit/*.test.mjs'");
  const t = String(s.test || "");
  assert.match(t, /tests\/acceptance/, "npm test still runs acceptance tests");
  const u = t.search(/test:unit|tests\/unit/);
  assert.ok(u >= 0, `npm test runs unit tests: ${t}`);
  assert.ok(u < t.indexOf("tests/acceptance"), "unit runs before acceptance");
  assert.match(t, /&&/, "chained with && so a unit failure fails npm test");
});

test("no new dependencies and no test frameworks added", () => {
  const p = pkg();
  assert.deepEqual(Object.keys(p.dependencies || {}).sort(), ["next", "postgres", "react", "react-dom"]);
  assert.deepEqual(
    Object.keys(p.devDependencies || {}).sort(),
    ["@axe-core/playwright", "@eslint/eslintrc", "@playwright/test", "@tailwindcss/postcss", "@types/node", "@types/react", "@types/react-dom", "eslint", "eslint-config-next", "tailwindcss", "typescript"].sort(),
  );
  assert.equal(p.engines, undefined, "no engines field");
});

test("unit test uses node:test and imports chart.ts directly", () => {
  const p = join(root, unitRel);
  assert.ok(existsSync(p), `${unitRel} should exist`);
  const src = readFileSync(p, "utf8");
  assert.match(src, /from\s+["']node:test["']/);
  assert.match(src, /from\s+["']node:assert(\/strict)?["']/);
  assert.match(src, /["']\.\.\/\.\.\/src\/lib\/chart\.ts["']/, "plain relative .ts import");
  assert.doesNotMatch(src, /vitest|jest|esbuild|tsx|transpileModule/);
});

test("unit tests pass against the real chart.ts", () => {
  assert.ok(existsSync(join(root, unitRel)), `${unitRel} should exist`);
  const r = runNodeTest(root, unitRel);
  assert.equal(r.status, 0, `unit tests should pass:\n${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /(# |ℹ )pass [1-9]/, `at least one passing test:\n${r.stdout}`);
  assert.match(r.stdout, /(# |ℹ )fail 0/, "no failing tests");
});

test("unit tests fail when linearScale is broken", () => {
  assert.ok(existsSync(join(root, unitRel)), `${unitRel} should exist`);
  const real = readFileSync(join(root, "src/lib/chart.ts"), "utf8");
  const needle = "r0 + ((v - d0) / (d1 - d0)) * (r1 - r0)";
  assert.ok(real.includes(needle), "chart.ts scale formula unchanged");
  const ok = runNodeTest(sandbox(real), unitRel);
  assert.equal(ok.status, 0, `sandbox copy with the real chart.ts passes:\n${ok.stdout}\n${ok.stderr}`);
  const broken = real.replace(needle, "r0 + ((v - d0) / (d1 - d0)) * (r1 - r0) * 1.1");
  const r = runNodeTest(sandbox(broken), unitRel);
  assert.notEqual(r.status, 0, "unit tests must fail when the scale is broken");
});

test("unit tests fail when the degenerate-domain guard is broken", () => {
  assert.ok(existsSync(join(root, unitRel)), `${unitRel} should exist`);
  const real = readFileSync(join(root, "src/lib/chart.ts"), "utf8");
  assert.ok(real.includes("if (d0 === d1) return () => r0;"));
  const broken = real.replace("if (d0 === d1) return () => r0;", "");
  const r = runNodeTest(sandbox(broken), unitRel);
  assert.notEqual(r.status, 0, "unit tests must catch a NaN from a degenerate domain");
});

test("README documents test:unit", () => {
  const md = readFileSync(join(root, "README.md"), "utf8");
  assert.match(md, /test:unit/);
});
