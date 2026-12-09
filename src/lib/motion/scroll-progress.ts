export type ScrollRange = { start: number; end: number };

export const DEFAULT_RANGE: ScrollRange = { start: 0.2, end: 0.6 };

export const SWEEP_MS = 3000;

function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

export function progressFromRect(
  rect: { top: number; height: number },
  viewportH: number,
  range: ScrollRange = DEFAULT_RANGE,
): number {
  if (
    !Number.isFinite(rect.top) ||
    !Number.isFinite(rect.height) ||
    !Number.isFinite(viewportH) ||
    viewportH <= 0
  ) {
    return 0;
  }
  const startTop = viewportH - range.start * rect.height;
  const endTop = viewportH - range.end * (viewportH + rect.height);
  const span = startTop - endTop;
  if (span === 0) return 0;
  const p = (startTop - rect.top) / span;
  return Number.isFinite(p) ? clamp01(p) : 0;
}

export function weekFromProgress(p: number, maxWeek = 26): number {
  return Math.round(clamp01(p) * maxWeek);
}

export function createSweep(opts: { durationMs?: number; maxWeek?: number } = {}): {
  step(nowMs: number): { progress: number; week: number; done: boolean };
} {
  const durationMs = opts.durationMs ?? SWEEP_MS;
  const maxWeek = opts.maxWeek ?? 26;
  let start: number | null = null;
  let finished = false;
  return {
    step(nowMs: number) {
      if (start === null) start = nowMs;
      const raw = durationMs > 0 ? (nowMs - start) / durationMs : 1;
      const progress = finished ? 1 : clamp01(raw);
      const done = progress >= 1;
      if (done) finished = true;
      return { progress, week: weekFromProgress(progress, maxWeek), done };
    },
  };
}

export function once<A extends unknown[], R>(
  fn: (...args: A) => R,
): (...args: A) => R | undefined {
  let called = false;
  return (...args: A) => {
    if (called) return undefined;
    called = true;
    return fn(...args);
  };
}
