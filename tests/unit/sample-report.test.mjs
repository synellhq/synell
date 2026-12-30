import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

let modPromise;
function load() {
  modPromise ??= (async () => {
    const ts = (await import("typescript")).default;
    const out = ts.transpileModule(readFileSync(join(process.cwd(), "src/lib/sample-report.ts"), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const dir = mkdtempSync(join(tmpdir(), "sample-report-unit-"));
    tmpDirs.push(dir);
    const file = join(dir, "sample-report.mjs");
    writeFileSync(file, out);
    return import(pathToFileURL(file).href);
  })();
  return modPromise;
}

test("dayCountLine", async () => {
  const { dayCountLine } = await load();
  assert.equal(dayCountLine({ betterWord: "Steadier", daysBetter: 11, daysTotal: 14 }), "Steadier after the dose on 11 of 14 days");
  assert.equal(dayCountLine({ betterWord: "Steadier", daysBetter: 1, daysTotal: 1 }), "Steadier after the dose on 1 of 1 day");
});

test("upIsBetter", async () => {
  const { upIsBetter } = await load();
  assert.equal(upIsBetter(5, true), -5);
  assert.equal(upIsBetter(5, false), 5);
});

test("RESULT_KINDS and measures", async () => {
  const { RESULT_KINDS, SAMPLE_REPORT } = await load();
  assert.deepEqual([...RESULT_KINDS], ["Clear difference", "No clear difference", "Not enough days yet"]);
  assert.ok(SAMPLE_REPORT.measures.some((m) => m.result !== "Clear difference"));
});
