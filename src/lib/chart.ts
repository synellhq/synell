export type Point = { x: number; y: number };
export type Scale = (v: number) => number;
export type Window = { start: number; end: number };
export type Rect = { x: number; y: number; width: number; height: number };
export type SampleDay = {
  label: string;
  doseTime: number;
  window: Window;
  points: readonly Point[];
};

export function linearScale(
  domain: readonly [number, number],
  range: readonly [number, number],
): Scale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  if (d0 === d1) return () => r0;
  return (v: number) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
}

function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
}

export function seriesToPath(points: readonly Point[], x: Scale, y: Scale): string {
  return points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${round2(x(p.x))} ${round2(y(p.y))}`)
    .join(" ");
}

export function windowRect(w: Window, x: Scale, yRange: readonly [number, number]): Rect {
  const x0 = x(w.start);
  const x1 = x(w.end);
  return {
    x: Math.min(x0, x1),
    y: Math.min(yRange[0], yRange[1]),
    width: Math.abs(x1 - x0),
    height: Math.abs(yRange[1] - yRange[0]),
  };
}

// Illustrative sample data only: not measured, not clinical. x is decimal hours, y is a 0-100 focus score.
export const SAMPLE_DAY: SampleDay = {
  label: "Sample school day (illustrative, not real data)",
  doseTime: 7.5,
  window: { start: 8.5, end: 14.5 },
  points: [
    { x: 7, y: 22 },
    { x: 8, y: 38 },
    { x: 9, y: 66 },
    { x: 10, y: 80 },
    { x: 11, y: 84 },
    { x: 12, y: 82 },
    { x: 13, y: 78 },
    { x: 14, y: 72 },
    { x: 15, y: 54 },
    { x: 16, y: 40 },
    { x: 17, y: 30 },
    { x: 18, y: 24 },
  ],
};
