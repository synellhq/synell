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

test("package.json has test:unit, test:acceptance and a test script that runs both", () => {
  const pkg = JSON.parse(read("package.json"));
  const s = pkg.scripts || {};
  assert.equal(s["test:unit"], "vitest run");
  assert.equal(s["test:acceptance"], "node --test tests/acceptance/*.test.mjs");
  const t = String(s.test || "");
  assert.match(t, /npm run test:unit/);
  assert.match(t, /npm run test:acceptance/);
  assert.ok(t.indexOf("test:unit") < t.indexOf("test:acceptance"), "unit runs before acceptance");
  assert.match(s.build, /next build/, "build script unchanged");
  assert.match(s.typecheck, /tsc --noEmit/, "typecheck script unchanged");
  assert.ok(!pkg.dependencies?.vitest, "vitest is never a runtime dependency");
});

test("vitest.config.ts uses node env, includes src/lib and tests/unit, excludes acceptance and e2e", () => {
  const src = read("vitest.config.ts");
  assert.match(src, /from\s+["']vitest\/config["']/);
  assert.match(src, /defineConfig\s*\(/);
  assert.match(src, /environment\s*:\s*["']node["']/);
  assert.ok(src.includes("src/lib/**/*.test.ts"), "includes src/lib/**/*.test.ts");
  assert.ok(src.includes("tests/unit/**/*.test.ts"), "includes tests/unit/**/*.test.ts");
  const ex = src.match(/exclude\s*:\s*\[([\s\S]*?)\]/);
  assert.ok(ex, "has an exclude array");
  assert.match(ex[1], /tests\/acceptance/);
  assert.match(ex[1], /tests\/e2e/);
  assert.doesNotMatch(src, /globals\s*:\s*true/, "no globals");
});

test("src/lib/chart.test.ts is a vitest unit test covering the chart exports and edge cases", () => {
  const src = read("src/lib/chart.test.ts");
  assert.match(src, /from\s+["']vitest["']/);
  assert.match(src, /from\s+["']\.\/chart(\.ts)?["']/);
  for (const name of ["linearScale", "seriesToPath", "windowRect", "SAMPLE_DAY"]) {
    assert.ok(src.includes(name), `tests ${name}`);
  }
  const cases = src.match(/\b(it|test)\s*\(/g) || [];
  assert.ok(cases.length >= 8, `expected at least 8 test cases, got ${cases.length}`);
  assert.match(src, /isFinite/, "checks degenerate domain gives finite values");
  assert.match(src, /-0/, "covers -0 normalization");
});

test("tsconfig keeps vitest files out of tsc so typecheck passes without vitest installed", () => {
  const cfg = JSON.parse(read("tsconfig.json"));
  const ex = cfg.exclude || [];
  assert.ok(ex.includes("node_modules"), "still excludes node_modules");
  assert.ok(ex.includes("**/*.test.ts"), "excludes **/*.test.ts");
  assert.ok(ex.includes("vitest.config.ts"), "excludes vitest.config.ts");
  assert.equal(cfg.compilerOptions?.strict, true, "still strict");
  assert.ok((cfg.include || []).includes("**/*.ts"), "include unchanged");
});

test("no vitest file lives under tests/acceptance", () => {
  assert.ok(!existsSync(join(root, "tests/acceptance/chart.test.ts")));
});
