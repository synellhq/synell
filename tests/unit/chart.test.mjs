import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linearScale, seriesToPath, windowRect, SAMPLE_DAY } from '../../src/lib/chart.ts';

const id = (v) => v;

test('linearScale maps endpoints and midpoint exactly', () => {
  const s = linearScale([0, 10], [0, 200]);
  assert.equal(s(0), 0);
  assert.equal(s(10), 200);
  assert.equal(s(5), 100);
  const t = linearScale([7, 18], [40, 700]);
  assert.equal(t(7), 40);
  assert.equal(t(18), 700);
  assert.equal(t(12.5), 370);
});

test('linearScale handles an inverted range', () => {
  const s = linearScale([0, 100], [300, 20]);
  assert.equal(s(0), 300);
  assert.equal(s(100), 20);
  assert.equal(s(50), 160);
  assert.equal(s(25), 230);
});

test('linearScale with a degenerate domain returns r0 for any input', () => {
  const s = linearScale([5, 5], [10, 90]);
  for (const v of [5, 0, -3, 100, 5.5, Number.MAX_SAFE_INTEGER]) {
    const out = s(v);
    assert.equal(out, 10);
    assert.ok(Number.isFinite(out), `finite for ${v}`);
  }
});

test('linearScale extrapolates outside the domain without clamping', () => {
  const s = linearScale([0, 10], [0, 200]);
  assert.equal(s(20), 400);
  assert.equal(s(-5), -100);
});

test('linearScale handles negative and fractional inputs', () => {
  const s = linearScale([-10, 10], [0, 100]);
  assert.equal(s(-10), 0);
  assert.equal(s(0), 50);
  assert.equal(s(10), 100);
  assert.equal(s(-5), 25);
  assert.equal(s(2.5), 62.5);
  const f = linearScale([0, 1], [0, 8]);
  assert.equal(f(0.25), 2);
  assert.equal(f(0.5), 4);
  assert.equal(f(-0.75), -6);
});

test('seriesToPath returns an empty string for no points', () => {
  assert.equal(seriesToPath([], id, id), '');
});

test('seriesToPath with one point gives only a move command', () => {
  assert.equal(seriesToPath([{ x: 3, y: 4 }], id, id), 'M 3 4');
});

test('seriesToPath builds an exact multi-point path through the scales', () => {
  const x = linearScale([0, 10], [0, 200]);
  const y = linearScale([0, 100], [300, 20]);
  const path = seriesToPath(
    [
      { x: 0, y: 0 },
      { x: 5, y: 50 },
      { x: 10, y: 100 },
    ],
    x,
    y,
  );
  assert.equal(path, 'M 0 300 L 100 160 L 200 20');
});

test('seriesToPath rounds to 2 decimals', () => {
  assert.equal(seriesToPath([{ x: 1 / 3, y: 2 / 3 }], id, id), 'M 0.33 0.67');
  assert.equal(seriesToPath([{ x: 1.005, y: 12.3456 }], id, id), 'M 1 12.35');
});

test('seriesToPath renders -0 as 0', () => {
  assert.equal(seriesToPath([{ x: -0, y: -0.001 }], id, id), 'M 0 0');
  const path = seriesToPath([{ x: -0, y: -0 }], id, id);
  assert.ok(!path.includes('-0'), path);
});

test('windowRect gives exact x, y, width and height', () => {
  const x = linearScale([0, 10], [0, 200]);
  assert.deepEqual(windowRect({ start: 2, end: 5 }, x, [20, 300]), {
    x: 40,
    y: 20,
    width: 60,
    height: 280,
  });
});

test('windowRect is the same for swapped start/end or yRange', () => {
  const x = linearScale([0, 10], [0, 200]);
  const expected = { x: 40, y: 20, width: 60, height: 280 };
  assert.deepEqual(windowRect({ start: 5, end: 2 }, x, [20, 300]), expected);
  assert.deepEqual(windowRect({ start: 2, end: 5 }, x, [300, 20]), expected);
  assert.deepEqual(windowRect({ start: 5, end: 2 }, x, [300, 20]), expected);
});

test('windowRect with start === end has width 0', () => {
  const x = linearScale([0, 10], [0, 200]);
  assert.deepEqual(windowRect({ start: 4, end: 4 }, x, [0, 100]), {
    x: 80,
    y: 0,
    width: 0,
    height: 100,
  });
});

test('SAMPLE_DAY x values are strictly increasing', () => {
  const pts = SAMPLE_DAY.points;
  assert.ok(pts.length > 1);
  for (let i = 1; i < pts.length; i++) {
    assert.ok(pts[i].x > pts[i - 1].x, `x[${i}]=${pts[i].x} > x[${i - 1}]=${pts[i - 1].x}`);
  }
});

test('SAMPLE_DAY y values stay within 0..100', () => {
  for (const p of SAMPLE_DAY.points) {
    assert.ok(p.y >= 0 && p.y <= 100, `y=${p.y} in 0..100`);
  }
});

test('SAMPLE_DAY window is inside the day and after doseTime', () => {
  const pts = SAMPLE_DAY.points;
  const first = pts[0].x;
  const last = pts[pts.length - 1].x;
  const { start, end } = SAMPLE_DAY.window;
  assert.ok(start < end, 'window start before end');
  assert.ok(start >= first && end <= last, 'window inside the day');
  assert.ok(start > SAMPLE_DAY.doseTime, 'window starts after doseTime');
  assert.ok(SAMPLE_DAY.doseTime >= first && SAMPLE_DAY.doseTime <= last, 'doseTime inside the day');
});
