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

function read(rel) {
  const p = join(root, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  return readFileSync(p, "utf8");
}

let modPromise;
function loadChart() {
  if (!modPromise) {
    modPromise = (async () => {
      const src = read("src/lib/chart.ts");
      const ts = (await import("typescript")).default;
      const out = ts.transpileModule(src, {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      const dir = mkdtempSync(join(tmpdir(), "chart-test-"));
      tmpDirs.push(dir);
      const file = join(dir, "chart.mjs");
      writeFileSync(file, out);
      const mod = await import(pathToFileURL(file).href);
      for (const name of ["linearScale", "seriesToPath", "windowRect"]) {
        assert.equal(typeof mod[name], "function", `chart.ts exports ${name}`);
      }
      assert.ok(mod.SAMPLE_DAY && typeof mod.SAMPLE_DAY === "object", "chart.ts exports SAMPLE_DAY");
      return mod;
    })();
  }
  return modPromise;
}

const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, `${msg}: ${a} vs ${b}`);
const nums = (d) => (d.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || []).map(Number);

test("chart.ts is pure TS with no imports and no React", () => {
  const src = read("src/lib/chart.ts");
  assert.doesNotMatch(src, /^\s*import\s/m, "no imports");
  assert.doesNotMatch(src, /react|jsx|document\.|window\./i, "no React or DOM");
});

test("linearScale maps domain endpoints to range endpoints, including inverted ranges", async () => {
  const { linearScale } = await loadChart();
  const x = linearScale([0, 10], [0, 200]);
  close(x(0), 0, "x start");
  close(x(10), 200, "x end");
  close(x(5), 100, "x mid");
  const y = linearScale([0, 100], [300, 20]);
  close(y(0), 300, "y bottom");
  close(y(100), 20, "y top");
  close(y(50), 160, "y mid");
  const h = linearScale([7, 18], [40, 600]);
  close(h(7), 40, "hour start");
  close(h(18), 600, "hour end");
  const flat = linearScale([5, 5], [10, 90]);
  assert.ok(Number.isFinite(flat(5)), "degenerate domain gives a finite number");
});

test("seriesToPath starts with M at the first point and ends at the last point", async () => {
  const { linearScale, seriesToPath } = await loadChart();
  const xs = linearScale([0, 10], [0, 200]);
  const ys = linearScale([0, 100], [100, 0]);
  const pts = [
    { x: 0, y: 0 },
    { x: 2.5, y: 40 },
    { x: 6, y: 80 },
    { x: 10, y: 100 },
  ];
  const d = seriesToPath(pts, xs, ys);
  assert.equal(typeof d, "string");
  assert.match(d.trim(), /^M/, "path starts with M");
  assert.doesNotMatch(d, /NaN|undefined/);
  const n = nums(d);
  assert.equal(n.length, pts.length * 2, `one x,y pair per point: ${d}`);
  close(n[0], 0, "start x");
  close(n[1], 100, "start y");
  close(n[n.length - 2], 200, "end x");
  close(n[n.length - 1], 0, "end y");
  close(n[2], 50, "second x");
  close(n[3], 60, "second y");
  assert.equal(seriesToPath([], xs, ys), "", "empty series gives empty path");
});

test("windowRect spans the working window in x and the plot height in y", async () => {
  const { linearScale, windowRect } = await loadChart();
  const xs = linearScale([7, 18], [0, 1100]);
  const r = windowRect({ start: 8, end: 12 }, xs, [20, 300]);
  close(r.x, 100, "rect x");
  close(r.width, 400, "rect width");
  close(r.y, 20, "rect y");
  close(r.height, 280, "rect height");
  const inv = windowRect({ start: 8, end: 12 }, xs, [300, 20]);
  close(inv.y, 20, "inverted y range still gives top y");
  close(inv.height, 280, "inverted y range height");
  assert.ok(inv.width >= 0 && inv.height >= 0);
});

test("SAMPLE_DAY is a labelled sample school day with dose time and working window", async () => {
  const { SAMPLE_DAY } = await loadChart();
  assert.match(String(SAMPLE_DAY.label), /sample/i, "label says sample");
  const pts = SAMPLE_DAY.points;
  assert.ok(Array.isArray(pts) && pts.length >= 6, "at least 6 points");
  for (let i = 0; i < pts.length; i++) {
    assert.ok(Number.isFinite(pts[i].x) && Number.isFinite(pts[i].y));
    assert.ok(pts[i].y >= 0 && pts[i].y <= 100, "focus is 0..100");
    if (i > 0) assert.ok(pts[i].x > pts[i - 1].x, "x strictly increasing");
  }
  const first = pts[0].x;
  const last = pts[pts.length - 1].x;
  assert.ok(first >= 0 && last <= 24, "x is hours of day");
  const { doseTime, window } = SAMPLE_DAY;
  assert.ok(Number.isFinite(doseTime) && doseTime >= first && doseTime <= last, "dose time within the day");
  assert.ok(window && Number.isFinite(window.start) && Number.isFinite(window.end));
  assert.ok(window.start >= doseTime, "window starts at or after the dose");
  assert.ok(window.end > window.start, "window has positive length");
  assert.ok(window.end <= last, "window ends within the day");
});
