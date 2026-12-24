import { test } from "node:test";
import assert from "node:assert/strict";
import {
  progressFromRect,
  weekFromProgress,
  createSweep,
  once,
  SWEEP_MS,
} from "../../src/lib/motion/scroll-progress.ts";

test("progressFromRect worked examples and clamping", () => {
  assert.equal(progressFromRect({ top: 900, height: 500 }, 1000), 0);
  assert.equal(progressFromRect({ top: 500, height: 500 }, 1000), 0.5);
  assert.equal(progressFromRect({ top: 100, height: 500 }, 1000), 1);
  assert.equal(progressFromRect({ top: 5000, height: 500 }, 1000), 0);
  assert.equal(progressFromRect({ top: -5000, height: 500 }, 1000), 1);
  assert.equal(progressFromRect({ top: 1, height: 500 }, 0), 0);
  assert.equal(progressFromRect({ top: NaN, height: 500 }, 1000), 0);
});

test("weekFromProgress rounds and clamps", () => {
  assert.equal(weekFromProgress(0.3), 8);
  assert.equal(weekFromProgress(2), 26);
  assert.equal(weekFromProgress(-1), 0);
  assert.equal(weekFromProgress(NaN), 0);
  assert.equal(weekFromProgress(0.5, 10), 5);
});

test("createSweep runs and stays done", () => {
  assert.equal(SWEEP_MS, 3000);
  const s = createSweep();
  assert.equal(s.step(100).progress, 0);
  assert.equal(s.step(1600).week, 13);
  assert.equal(s.step(3100).done, true);
  const late = s.step(100000);
  assert.equal(late.done, true);
  assert.equal(late.week, 26);
});

test("once calls only the first time", () => {
  let n = 0;
  const f = once((x) => ++n + x);
  assert.equal(f(1), 2);
  assert.equal(f(1), undefined);
  assert.equal(n, 1);
});
