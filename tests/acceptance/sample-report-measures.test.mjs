import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const LIB = "src/lib/sample-report.ts";
const KINDS = ["Clear difference", "No clear difference", "Not enough days yet"];
const NO_STATS = /p[\s-]?values?\b|probabilit|confiden|significan|\d\s*%|\bodds\b|likelihood/i;

const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

let modPromise;
function load() {
  if (!modPromise) {
    modPromise = (async () => {
      const ts = (await import("typescript")).default;
      const out = ts.transpileModule(read(LIB), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      const dir = mkdtempSync(join(tmpdir(), "sample-measures-test-"));
      tmpDirs.push(dir);
      const file = join(dir, "sample-report.mjs");
      writeFileSync(file, out);
      return import(pathToFileURL(file).href);
    })();
  }
  return modPromise;
}

async function measures() {
  const { SAMPLE_REPORT } = await load();
  const ms = SAMPLE_REPORT.measures;
  assert.ok(Array.isArray(ms), "SAMPLE_REPORT.measures is an array");
  return ms;
}

function strings(v, out = []) {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => strings(x, out));
  return out;
}

test("RESULT_KINDS lists exactly the three result labels", async () => {
  const mod = await load();
  assert.ok(Array.isArray(mod.RESULT_KINDS), "exports RESULT_KINDS array");
  assert.deepEqual([...mod.RESULT_KINDS], KINDS);
});

test("each measure has a result kind, day counts, a lowerIsBetter flag and banded daily points", async () => {
  const ms = await measures();
  assert.ok(ms.length >= 2, "at least two sample measures");
  for (const m of ms) {
    assert.equal(typeof m.name, "string");
    assert.ok(m.name.trim().length > 0, "measure has a name");
    assert.doesNotMatch(m.name, /react/i, "name avoids 'react' (sample-report.ts must stay free of it)");
    assert.ok(KINDS.includes(m.result), `${m.name}: result is one of the three kinds, got ${m.result}`);
    assert.equal(typeof m.betterWord, "string");
    assert.ok(m.betterWord.trim().length > 0, `${m.name}: betterWord set`);
    assert.equal(typeof m.lowerIsBetter, "boolean", `${m.name}: lowerIsBetter flag`);
    assert.ok(Number.isInteger(m.daysTotal) && m.daysTotal > 0, `${m.name}: daysTotal positive integer`);
    assert.ok(Number.isInteger(m.daysBetter) && m.daysBetter >= 0 && m.daysBetter <= m.daysTotal, `${m.name}: 0 <= daysBetter <= daysTotal`);
    assert.ok(Array.isArray(m.points), `${m.name}: points array`);
    assert.equal(m.points.length, m.daysTotal, `${m.name}: one point per day`);
    let lastDay = -Infinity;
    for (const p of m.points) {
      for (const k of ["day", "value", "low", "high"]) assert.ok(Number.isFinite(p[k]), `${m.name}: point.${k} is a number`);
      assert.ok(p.low <= p.value && p.value <= p.high, `${m.name}: band low <= value <= high`);
      assert.ok(p.low < p.high, `${m.name}: band has width`);
      assert.ok(p.day > lastDay, `${m.name}: days strictly increasing`);
      lastDay = p.day;
    }
  }
});

test("sample has the steadiness measure at 11 of 14 days and at least one non-positive result", async () => {
  const ms = await measures();
  const steady = ms.find((m) => m.betterWord === "Steadier");
  assert.ok(steady, "a measure with betterWord 'Steadier'");
  assert.equal(steady.daysBetter, 11);
  assert.equal(steady.daysTotal, 14);
  assert.equal(steady.result, "Clear difference");
  assert.equal(steady.lowerIsBetter, true, "steadiness: lower variability is better");
  assert.ok(ms.some((m) => /slip/i.test(m.name)), "a slips measure");
  assert.ok(ms.some((m) => m.result !== "Clear difference"), "at least one measure is not a clear difference");
});

test("dayCountLine builds the day-count sentence", async () => {
  const mod = await load();
  assert.equal(typeof mod.dayCountLine, "function", "exports dayCountLine");
  const ms = await measures();
  const steady = ms.find((m) => m.betterWord === "Steadier");
  assert.equal(mod.dayCountLine(steady), "Steadier after the dose on 11 of 14 days");
  assert.equal(mod.dayCountLine({ betterWord: "Fewer slips", daysBetter: 6, daysTotal: 14 }), "Fewer slips after the dose on 6 of 14 days");
  assert.equal(mod.dayCountLine({ betterWord: "Steadier", daysBetter: 1, daysTotal: 1 }), "Steadier after the dose on 1 of 1 day");
});

test("upIsBetter flips lower-is-better values only", async () => {
  const mod = await load();
  assert.equal(typeof mod.upIsBetter, "function", "exports upIsBetter");
  assert.equal(mod.upIsBetter(42, true), -42);
  assert.equal(mod.upIsBetter(42, false), 42);
  assert.equal(mod.upIsBetter(-3, true), 3);
  assert.ok(mod.upIsBetter(10, true) > mod.upIsBetter(20, true), "a lower raw value plots higher when lower is better");
});

test("UNCLEAR_HELPER is a short line that points to the prescriber", async () => {
  const mod = await load();
  assert.equal(typeof mod.UNCLEAR_HELPER, "string", "exports UNCLEAR_HELPER");
  assert.ok(mod.UNCLEAR_HELPER.length >= 20 && mod.UNCLEAR_HELPER.length <= 200, "one short line");
  assert.match(mod.UNCLEAR_HELPER, /prescriber/i);
  assert.doesNotMatch(mod.UNCLEAR_HELPER, /!/);
});

test("no p-values, probabilities or confidence wording", async () => {
  const src = read(LIB);
  assert.doesNotMatch(src, /p-?values?\b|probabilit|confiden|significan/i, "source has no stats wording");
  const mod = await load();
  const ms = await measures();
  const all = [...strings(ms), String(mod.UNCLEAR_HELPER), ...ms.map((m) => mod.dayCountLine(m))];
  for (const s of all) assert.doesNotMatch(s, NO_STATS, `no stats wording in: ${s}`);
});
