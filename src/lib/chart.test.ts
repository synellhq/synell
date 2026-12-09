import { describe, it, expect } from "vitest";
import { linearScale, seriesToPath, windowRect, SAMPLE_DAY } from "./chart";

const identity = (v: number) => v;

describe("linearScale", () => {
  it("maps the middle of the domain to the middle of the range", () => {
    expect(linearScale([0, 10], [0, 100])(5)).toBe(50);
  });

  it("supports an inverted range", () => {
    const s = linearScale([0, 10], [100, 0]);
    expect(s(0)).toBe(100);
    expect(s(10)).toBe(0);
  });

  it("returns r0 for a degenerate domain without NaN or Infinity", () => {
    const s = linearScale([3, 3], [20, 80]);
    for (const v of [3, 0, -5, 1000]) {
      expect(s(v)).toBe(20);
      expect(Number.isFinite(s(v))).toBe(true);
    }
  });
});

describe("seriesToPath", () => {
  it("builds an M/L path from two points", () => {
    const path = seriesToPath(
      [
        { x: 1, y: 2 },
        { x: 3, y: 4 },
      ],
      identity,
      identity,
    );
    expect(path).toBe("M 1 2 L 3 4");
  });

  it("rounds coordinates to 2 decimals", () => {
    expect(seriesToPath([{ x: 1 / 3, y: 2 / 3 }], identity, identity)).toBe("M 0.33 0.67");
  });

  it("normalizes -0 to 0", () => {
    const negTiny = () => -0.001;
    const path = seriesToPath([{ x: 1, y: 1 }], negTiny, negTiny);
    expect(path).toBe("M 0 0");
    expect(path).not.toContain("-0");
  });

  it("returns an empty string for an empty series", () => {
    expect(seriesToPath([], identity, identity)).toBe("");
  });

  it("returns a lone M command for a single point", () => {
    const path = seriesToPath([{ x: 5, y: 6 }], identity, identity);
    expect(path).toBe("M 5 6");
    expect(path).not.toContain("L");
  });
});

describe("windowRect", () => {
  it("computes the rect with a normal scale", () => {
    const x = linearScale([0, 10], [0, 100]);
    expect(windowRect({ start: 2, end: 6 }, x, [0, 50])).toEqual({
      x: 20,
      y: 0,
      width: 40,
      height: 50,
    });
  });

  it("keeps width and height positive with a reversed scale and range", () => {
    const x = linearScale([0, 10], [100, 0]);
    const r = windowRect({ start: 2, end: 6 }, x, [50, 0]);
    expect(r.x).toBe(40);
    expect(r.y).toBe(0);
    expect(r.width).toBe(40);
    expect(r.height).toBe(50);
    expect(r.width).toBeGreaterThan(0);
    expect(r.height).toBeGreaterThan(0);
  });
});

describe("SAMPLE_DAY", () => {
  it("doses before the window opens and the window is ordered", () => {
    expect(SAMPLE_DAY.doseTime).toBeLessThan(SAMPLE_DAY.window.start);
    expect(SAMPLE_DAY.window.start).toBeLessThan(SAMPLE_DAY.window.end);
  });

  it("has points sorted ascending by x", () => {
    const xs = SAMPLE_DAY.points.map((p) => p.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });
});
