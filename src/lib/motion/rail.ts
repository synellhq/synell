function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

export function railFill(p: number): number {
  return clamp01(p);
}

export function activeStep(p: number, count = 3): number {
  if (!Number.isFinite(count) || count < 1) return 0;
  return Math.min(count - 1, Math.floor(clamp01(p) * count));
}
