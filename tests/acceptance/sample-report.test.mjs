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

const REL = "src/lib/sample-report.ts";
const DISCLAIMER = "Shows patterns in recorded data. Not a diagnosis, not a dose recommendation. Your prescriber decides.";

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

let modPromise;
function load() {
  if (!modPromise) {
    modPromise = (async () => {
      const src = read(REL);
      const ts = (await import("typescript")).default;
      const out = ts.transpileModule(src, {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      const dir = mkdtempSync(join(tmpdir(), "sample-report-test-"));
      tmpDirs.push(dir);
      const file = join(dir, "sample-report.mjs");
      writeFileSync(file, out);
      const mod = await import(pathToFileURL(file).href);
      assert.ok(mod.SAMPLE_REPORT && typeof mod.SAMPLE_REPORT === "object", "exports SAMPLE_REPORT");
      return mod.SAMPLE_REPORT;
    })();
  }
  return modPromise;
}

test("sample-report.ts is pure TS with no imports and no React", () => {
  const src = read(REL);
  assert.doesNotMatch(src, /^\s*import\s/m, "no imports");
  assert.doesNotMatch(src, /require\(/, "no require");
  assert.doesNotMatch(src, /react|jsx|document\.|window\./i, "no React or DOM");
});

test("header: sample teen, 14 days, 25 of 28 checks", async () => {
  const r = await load();
  const h = r.header;
  assert.ok(h && typeof h === "object", "header object");
  assert.match(String(h.subject), /sample teen/i);
  assert.equal(h.days, 14);
  assert.equal(h.checksDone, 25);
  assert.equal(h.checksPlanned, 28);
});

test("Dose A and Dose B each have a focus-by-hours-since-dose series", async () => {
  const r = await load();
  assert.ok(Array.isArray(r.doses), "doses array");
  const names = r.doses.map((d) => d.name);
  for (const want of ["Dose A", "Dose B"]) {
    const dose = r.doses.find((d) => d.name === want);
    assert.ok(dose, `${want} present (got ${names.join(", ")})`);
    const s = dose.series;
    assert.ok(Array.isArray(s) && s.length >= 5, `${want} has at least 5 points`);
    for (let i = 0; i < s.length; i++) {
      assert.ok(Number.isFinite(s[i].hours) && Number.isFinite(s[i].score), `${want} point ${i} is numeric`);
      assert.ok(s[i].hours >= 0 && s[i].hours <= 24, "hours since dose within a day");
      assert.ok(s[i].score >= 0 && s[i].score <= 100, "score is 0..100");
      if (i > 0) assert.ok(s[i].hours > s[i - 1].hours, "hours strictly increasing");
    }
  }
  const a = r.doses.find((d) => d.name === "Dose A").series.map((p) => p.score).join();
  const b = r.doses.find((d) => d.name === "Dose B").series.map((p) => p.score).join();
  assert.notEqual(a, b, "the two doses differ");
});

test("comparison rows, sleep pairs and questions are filled in", async () => {
  const r = await load();
  assert.ok(Array.isArray(r.comparison) && r.comparison.length >= 2, "comparison rows");
  for (const row of r.comparison) {
    assert.equal(typeof row.label, "string");
    assert.ok(row.label.trim().length > 0, "row label");
    assert.ok(row.doseA !== undefined && row.doseA !== null && String(row.doseA).trim() !== "", "doseA value");
    assert.ok(row.doseB !== undefined && row.doseB !== null && String(row.doseB).trim() !== "", "doseB value");
  }
  assert.ok(Array.isArray(r.sleep) && r.sleep.length >= 5, "sleep pairs");
  for (const p of r.sleep) {
    assert.ok(Number.isFinite(p.sleepHours) && p.sleepHours > 0 && p.sleepHours <= 14, "sleepHours");
    assert.ok(Number.isFinite(p.nextDayScore) && p.nextDayScore >= 0 && p.nextDayScore <= 100, "nextDayScore");
  }
  assert.ok(Array.isArray(r.questions) && r.questions.length >= 2, "questions to bring");
  for (const q of r.questions) assert.ok(typeof q === "string" && q.trim().length > 0, "question text");
});

test("disclaimer is exact", async () => {
  const r = await load();
  assert.equal(r.disclaimer, DISCLAIMER);
});
