import { progressFromRect } from "./scroll-progress";

/**
 * Stroke-dashoffset (0..1) for a line with pathLength=1. 1 = hidden, 0 = fully drawn.
 * Fully drawn once half the element has entered the viewport, like CSS `entry 0% entry 50%`.
 */
export function drawOffset(rect: { top: number; height: number }, viewportH: number): number {
  if (
    !Number.isFinite(rect.top) ||
    !Number.isFinite(rect.height) ||
    !Number.isFinite(viewportH) ||
    viewportH <= 0 ||
    rect.height <= 0
  ) {
    return 0;
  }
  const p = progressFromRect(rect, viewportH, {
    start: 0,
    end: (0.5 * rect.height) / (viewportH + rect.height),
  });
  return Math.min(1, Math.max(0, 1 - p));
}
