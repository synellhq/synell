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

const BRINGS = "focus by hours since dose, on vs off, sleep, mood and appetite";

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
      const dir = mkdtempSync(join(tmpdir(), "logged-effects-test-"));
      tmpDirs.push(dir);
      const file = join(dir, "sample-report.mjs");
      writeFileSync(file, out);
      const mod = await import(pathToFileURL(file).href);
      return mod.SAMPLE_REPORT;
    })();
  }
  return modPromise;
}

test("SAMPLE_REPORT.loggedEffects has a 'Sample data' label and a 'logged by you' caption", async () => {
  const r = await load();
  const le = r.loggedEffects;
  assert.ok(le && typeof le === "object", "SAMPLE_REPORT.loggedEffects object");
  assert.equal(le.label, "Sample data");
  assert.equal(typeof le.caption, "string");
  assert.match(le.caption, /logged by you/i, "caption says 'logged by you'");
});

test("loggedEffects has Mood, Appetite and Sleep rows rated by hours since dose", async () => {
  const r = await load();
  const le = r.loggedEffects;
  assert.ok(le, "loggedEffects present");
  assert.ok(Array.isArray(le.hours) && le.hours.length >= 3, "hours array");
  for (let i = 0; i < le.hours.length; i++) {
    assert.ok(Number.isFinite(le.hours[i]) && le.hours[i] >= 0 && le.hours[i] <= 24, "hour in 0..24");
    if (i > 0) assert.ok(le.hours[i] > le.hours[i - 1], "hours strictly increasing");
  }
  assert.ok(Array.isArray(le.levels) && le.levels.length >= 2, "levels array");
  for (const l of le.levels) assert.ok(typeof l === "string" && l.trim().length > 0, "level words");
  assert.ok(Array.isArray(le.rows), "rows array");
  assert.deepEqual(le.rows.map((x) => x.name), ["Mood", "Appetite", "Sleep"]);
  for (const row of le.rows) {
    assert.equal(row.ratings.length, le.hours.length, `${row.name} has one rating slot per hour`);
    let logged = 0;
    for (const v of row.ratings) {
      if (v === null) continue;
      assert.ok(Number.isInteger(v) && v >= 1 && v <= le.levels.length, `${row.name} rating ${v} indexes levels`);
      logged++;
    }
    assert.ok(logged >= 1, `${row.name} has at least one logged rating`);
  }
});

test("loggedEffects copy never claims measuring, detecting or diagnosing, and quotes no counts", async () => {
  const r = await load();
  const text = JSON.stringify(r.loggedEffects ?? {});
  assert.ok(r.loggedEffects, "loggedEffects present");
  assert.doesNotMatch(text, /measur|detect|diagnos|side[- ]effect/i);
  assert.doesNotMatch(text, /\d+\s*(of|\/)\s*18|\d+\s*%/, "no statistics");
});

test("DoseReport renders loggedEffects under the focus chart, accessibly, with no claims", () => {
  const raw = read("components/DoseReport.tsx");
  const src = stripComments(raw);
  assert.match(src, /SAMPLE_REPORT\.loggedEffects\b/, "renders SAMPLE_REPORT.loggedEffects");
  assert.match(src, /<DoseChart\s*\/>/, "focus chart still rendered");
  assert.match(src, /seriesToPath\(/, "focus chart still drawn with seriesToPath");
  assert.match(src, /\.levels\b/, "ratings shown with level words, not colour alone");
  assert.match(src, /aria-label|<caption\b/, "row has an aria-label or table caption");
  assert.doesNotMatch(raw.replace(/\bSAMPLE_REPORT\.measures\b/g, ""), /\bmeasured\b|\bmeasures\b|detect|diagnos|side[- ]effect/i, "no measure/detect/diagnose claims");
  assert.doesNotMatch(raw, /Logged by you|logged by you/, "caption text comes from data, not hard-coded");
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, "no raw hex colours");
  assert.doesNotMatch(src, /\b(text|bg|fill|stroke|border)-(red|blue|green|gray|grey|slate|zinc|neutral|violet|purple|indigo|black|white|yellow|orange|amber)\b/, "palette tokens only");
});

test("prescriber line lists mood, appetite and sleep everywhere", () => {
  const hiw = read("components/HowItWorks.tsx");
  assert.ok(hiw.includes(BRINGS), `HowItWorks step 3 includes '${BRINGS}'`);
  assert.doesNotMatch(hiw, /\bmeasured\b|detect|diagnos/i);
  const brand = read("BRAND.md");
  assert.match(brand, /on vs off, sleep, mood and appetite/, "BRAND.md report description lists mood, appetite and sleep");
  for (const rel of ["components/Hero.tsx", "components/FAQ.tsx", "components/ForParents.tsx", "components/DoseReport.tsx", "app/page.tsx", "app/layout.tsx", "app/opengraph-image.tsx"]) {
    const s = read(rel);
    if (/focus by hours since dose, dose vs dose/i.test(s)) assert.ok(s.includes("mood, appetite and sleep"), `${rel} prescriber line updated`);
    assert.doesNotMatch(s, /\b1[38]\s*(of|\/)\s*18\b|18 (public )?(parent-forum )?threads/i, `${rel} quotes no forum counts`);
  }
});
