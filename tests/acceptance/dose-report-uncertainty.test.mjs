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

const THIN = "Not enough checks yet to compare";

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

let modPromise;
function load() {
  if (!modPromise) {
    modPromise = (async () => {
      const src = read("src/lib/sample-report.ts");
      const ts = (await import("typescript")).default;
      const out = ts.transpileModule(src, {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      const dir = mkdtempSync(join(tmpdir(), "dose-uncertainty-test-"));
      tmpDirs.push(dir);
      const file = join(dir, "sample-report.mjs");
      writeFileSync(file, out);
      return import(pathToFileURL(file).href);
    })();
  }
  return modPromise;
}

function dose(r, name) {
  const d = r.doses.find((x) => x.name === name);
  assert.ok(d, `${name} present`);
  return d;
}

test("sample data: weekly averages with 12 and 13 checks, a valid range, minChecks and the thin-data note", async () => {
  const mod = await load();
  const r = mod.SAMPLE_REPORT;
  assert.equal(r.thinDataNote, THIN, "thinDataNote text is exact");
  assert.ok(Number.isInteger(r.minChecks) && r.minChecks > 0, "minChecks is a positive integer");
  const a = dose(r, "Dose A").weekly;
  const b = dose(r, "Dose B").weekly;
  assert.ok(a && b, "each dose has a weekly average");
  assert.equal(a.checks, 12, "Dose A has 12 checks");
  assert.equal(b.checks, 13, "Dose B has 13 checks");
  assert.equal(a.checks + b.checks, r.header.checksDone, "weekly checks add up to checks done");
  for (const w of [a, b]) {
    for (const k of ["mean", "low", "high"]) assert.ok(Number.isFinite(w[k]), `${k} is a number`);
    assert.ok(w.low >= 0 && w.high <= 100, "range inside 0..100");
    assert.ok(w.low <= w.mean && w.mean <= w.high, "low <= mean <= high");
    assert.ok(w.high > w.low, "range has width");
    assert.ok(w.checks >= r.minChecks, "sample doses have enough checks");
  }
});

test("checksLabel reads 'Dose A, 12 checks' and handles the singular", async () => {
  const mod = await load();
  assert.equal(typeof mod.checksLabel, "function", "exports checksLabel");
  assert.equal(mod.checksLabel("Dose A", 12), "Dose A, 12 checks");
  assert.equal(mod.checksLabel("Dose B", 13), "Dose B, 13 checks");
  assert.equal(mod.checksLabel("Dose C", 1), "Dose C, 1 check");
  assert.equal(mod.checksLabel("Dose C", 0), "Dose C, 0 checks");
});

test("averageBand: threshold boundary, zero checks, clamping and no NaN", async () => {
  const mod = await load();
  const band = mod.averageBand;
  assert.equal(typeof band, "function", "exports averageBand");

  const atMin = band({ checks: 10, mean: 50, low: 40, high: 60 }, 10);
  assert.equal(atMin.thin, false, "checks === minChecks is enough");
  assert.equal(atMin.left, 40);
  assert.equal(atMin.width, 20);
  assert.equal(atMin.mean, 50);

  assert.equal(band({ checks: 9, mean: 50, low: 40, high: 60 }, 10).thin, true, "below minChecks is thin");
  const zero = band({ checks: 0, mean: 0, low: 0, high: 0 }, 10);
  assert.equal(zero.thin, true, "0 checks is thin");
  assert.doesNotMatch(JSON.stringify(zero), /NaN|null/, "no NaN for 0 checks");

  const wide = band({ checks: 20, mean: 50, low: -10, high: 130 }, 10);
  assert.equal(wide.thin, false);
  assert.equal(wide.left, 0, "left clamped to 0");
  assert.equal(wide.width, 100, "width clamped to the track");
  assert.equal(wide.mean, 50);

  const inverted = band({ checks: 20, mean: 65, low: 70, high: 60 }, 10);
  assert.ok(Number.isFinite(inverted.width) && inverted.width >= 0, "width never negative");
  assert.ok(inverted.left >= 0 && inverted.left <= 100, "left within track");

  const r = mod.SAMPLE_REPORT;
  for (const d of r.doses) {
    const b = band(d.weekly, r.minChecks);
    assert.equal(b.thin, false, `${d.name} sample band is drawn`);
    for (const k of ["left", "width", "mean"]) {
      assert.ok(Number.isFinite(b[k]) && b[k] >= 0 && b[k] <= 100, `${d.name} ${k} in 0..100`);
    }
    assert.ok(b.left + b.width <= 100.0001, "band stays inside the track");
  }
});

test("DoseReport renders labelled weekly averages with a data-range band and the thin-data line from data", () => {
  const raw = read("components/DoseReport.tsx");
  const src = stripComments(raw);
  assert.match(src, /import\s*\{[^}]*\bchecksLabel\b[^}]*\}\s*from\s*["'](?:@\/src\/lib\/sample-report|(?:\.\.\/)+src\/lib\/sample-report)["']/, "imports checksLabel");
  assert.match(src, /import\s*\{[^}]*\baverageBand\b[^}]*\}\s*from\s*["'](?:@\/src\/lib\/sample-report|(?:\.\.\/)+src\/lib\/sample-report)["']/, "imports averageBand");
  assert.match(src, /checksLabel\(\s*\w+\.name\s*,\s*\w+\.weekly\.checks\s*\)/, "label built from dose name and weekly checks");
  assert.match(src, /averageBand\(\s*\w+\.weekly\s*,\s*SAMPLE_REPORT\.minChecks\s*\)/, "band uses SAMPLE_REPORT.minChecks");
  const ranges = src.match(/\bdata-range\b/g) || [];
  assert.equal(ranges.length, 1, "exactly one data-range element in the per-dose map");
  assert.match(src, /\{\s*SAMPLE_REPORT\.thinDataNote\s*\}/, "thin-data line rendered from SAMPLE_REPORT.thinDataNote");
  assert.match(src, /\.thin\b/, "thin doses branch on band.thin");
  assert.ok(!raw.includes(THIN), "thin-data text comes from data, not hard-coded");
  assert.match(src + read("src/lib/sample-report.ts"), /how sure/i, "band explained as 'how sure'");
  assert.match(src, /<DoseChart\s*\/>/, "hours-after-dose chart still rendered");
  assert.match(src, /seriesToPath\(/, "chart still drawn with seriesToPath");
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, "no raw hex colours");
  assert.doesNotMatch(src, /\b(text|bg|fill|stroke|border)-(red|blue|green|gray|grey|slate|zinc|neutral|violet|purple|indigo|black|white|yellow|orange|amber)\b/, "palette tokens only");
  assert.doesNotMatch(src, /\banimate-/, "no animation classes");
  assert.doesNotMatch(raw, /validated|proven|clinically|accurate|\bmeasured\b|detect|diagnos/i, "no claims");
});
