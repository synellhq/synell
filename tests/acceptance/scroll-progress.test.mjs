import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const FILE = "src/lib/motion/scroll-progress.ts";

async function mod() {
  assert.ok(existsSync(join(root, FILE)), `${FILE} should exist`);
  return import(pathToFileURL(join(root, FILE)).href);
}

const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} != ${b}`);

test("progressFromRect maps entry 20% -> cover 60% onto 0..1, clamped", async () => {
  const { progressFromRect } = await mod();
  assert.equal(typeof progressFromRect, "function");
  const h = 500;
  const vh = 1000;
  close(progressFromRect({ top: 900, height: h }, vh), 0, "start of range");
  close(progressFromRect({ top: 500, height: h }, vh), 0.5, "midpoint");
  close(progressFromRect({ top: 100, height: h }, vh), 1, "end of range");
  close(progressFromRect({ top: 1200, height: h }, vh), 0, "below viewport clamps to 0");
  close(progressFromRect({ top: -800, height: h }, vh), 1, "past the end clamps to 1");
  close(progressFromRect({ top: 500, height: h }, vh, { start: 0.2, end: 0.6 }), 0.5, "explicit default range");
});

test("progressFromRect is finite and 0 for degenerate input", async () => {
  const { progressFromRect } = await mod();
  assert.equal(progressFromRect({ top: 100, height: 500 }, 0), 0);
  assert.equal(progressFromRect({ top: NaN, height: 500 }, 1000), 0);
  assert.equal(progressFromRect({ top: 100, height: 500 }, Infinity), 0);
});

test("weekFromProgress rounds to a week in 0..maxWeek (default 26)", async () => {
  const { weekFromProgress } = await mod();
  assert.equal(weekFromProgress(0), 0);
  assert.equal(weekFromProgress(1), 26);
  assert.equal(weekFromProgress(0.5), 13);
  assert.equal(weekFromProgress(0.3), 8, "rounds 7.8 to 8");
  assert.equal(weekFromProgress(1.7), 26, "clamped high");
  assert.equal(weekFromProgress(-1), 0, "clamped low");
  assert.equal(weekFromProgress(NaN), 0);
  assert.equal(weekFromProgress(0.5, 10), 5, "custom maxWeek");
});

test("createSweep steps 0 -> 26 over 3 seconds and stays done", async () => {
  const { createSweep, SWEEP_MS } = await mod();
  assert.equal(SWEEP_MS, 3000);
  const s = createSweep();
  const a = s.step(1000);
  assert.equal(a.week, 0);
  assert.equal(a.done, false);
  close(a.progress, 0, "first step starts the sweep");
  const b = s.step(2500);
  close(b.progress, 0.5, "halfway after 1.5s");
  assert.equal(b.week, 13);
  assert.equal(b.done, false);
  const c = s.step(4000);
  assert.equal(c.week, 26);
  assert.equal(c.done, true);
  close(c.progress, 1, "complete after 3s");
  const d = s.step(9000);
  assert.equal(d.week, 26);
  assert.equal(d.done, true);
  const custom = createSweep({ durationMs: 1000, maxWeek: 10 });
  custom.step(0);
  assert.equal(custom.step(500).week, 5);
});

test("once runs the completion callback a single time", async () => {
  const { once } = await mod();
  let calls = 0;
  let seen;
  const fire = once((x) => {
    calls++;
    seen = x;
    return "ok";
  });
  assert.equal(fire("a"), "ok");
  fire("b");
  fire("c");
  assert.equal(calls, 1);
  assert.equal(seen, "a");
});
