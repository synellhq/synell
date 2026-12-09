"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type RefObject,
} from "react";
import { track } from "@/src/lib/client/track";
import { createSweep, once, progressFromRect, weekFromProgress } from "@/src/lib/motion/scroll-progress";
import { HORIZON_WEEKS, type UrgencyResult } from "@/src/lib/urgency";

type Cause = "scroll" | "sweep" | "reset" | "park";

function normalizeWeek(week: number): number {
  if (!Number.isFinite(week)) return HORIZON_WEEKS;
  const n = Math.round(week);
  return n < 0 ? 0 : n > HORIZON_WEEKS ? HORIZON_WEEKS : n;
}

export function countsByWeek(result: UrgencyResult, week: number): { visits: number; checkins: number } {
  const n = normalizeWeek(week);
  return {
    visits: result.guesswork.visitWeeks.filter((w) => w <= n).length,
    checkins: result.daily.checksPerWeek * n,
  };
}

export function createCompletion(fire: () => void): (week: number, cause: Cause) => void {
  const fireOnce = once(fire);
  return (week, cause) => {
    if (cause !== "scroll" && cause !== "sweep") return;
    if (!Number.isFinite(week) || week < HORIZON_WEEKS) return;
    fireOnce();
  };
}

// One per page lifetime, so strict-mode double effects can't fire it twice.
const reportCompletion = createCompletion(() => track("interactive_completed"));

export default function Playhead({ week }: { week: number }) {
  const n = normalizeWeek(week);
  const style = { "--ph": `${(n / HORIZON_WEEKS) * 100}%` } as CSSProperties;
  return (
    <div className="pointer-events-none absolute inset-0">
      <div
        style={style}
        className="absolute inset-x-0 top-[var(--ph)] sm:inset-x-auto sm:top-0 sm:bottom-0 sm:left-[var(--ph)]"
      >
        <span aria-hidden="true" className="absolute left-0 top-0 block h-px w-full bg-ink sm:h-full sm:w-px" />
        <span className="absolute right-0 top-0 rounded-md bg-ink px-1 text-[10px] font-semibold leading-tight text-card sm:right-auto sm:left-1">
          Week {n}
        </span>
      </div>
    </div>
  );
}

const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReduced(cb: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia(REDUCE_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function getReduced(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(REDUCE_QUERY).matches;
}

function getReducedServer(): boolean {
  return false;
}

export function usePlayhead(ref: RefObject<HTMLElement | null>): {
  week: number;
  reducedMotion: boolean;
  play: () => void;
  reset: () => void;
} {
  const [week, setWeek] = useState<number>(HORIZON_WEEKS);
  const [manual, setManual] = useState(false);
  const reducedMotion = useSyncExternalStore(subscribeReduced, getReduced, getReducedServer);
  const sweepFrame = useRef(0);
  const sweeping = useRef(false);

  const stopSweep = useCallback(() => {
    if (sweepFrame.current) cancelAnimationFrame(sweepFrame.current);
    sweepFrame.current = 0;
    sweeping.current = false;
  }, []);

  // Reduced motion: no sweep, parked at the last week (never counts as completion).
  useEffect(() => {
    if (!reducedMotion) return;
    stopSweep();
    reportCompletion(HORIZON_WEEKS, "park");
  }, [reducedMotion, stopSweep]);

  // Scroll driving: only while the lanes are on screen.
  useEffect(() => {
    if (reducedMotion || manual) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;

    let frame = 0;
    let listening = false;
    const compute = () => {
      frame = 0;
      if (sweeping.current) return;
      const rect = el.getBoundingClientRect();
      if (!(rect.height > 0)) return;
      const w = normalizeWeek(weekFromProgress(progressFromRect(rect, window.innerHeight), HORIZON_WEEKS));
      setWeek(w);
      reportCompletion(w, "scroll");
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(compute);
    };

    const observer = new IntersectionObserver((entries) => {
      const visible = entries.some((e) => e.isIntersecting);
      if (visible && !listening) {
        window.addEventListener("scroll", schedule, { passive: true });
        listening = true;
        schedule();
      } else if (!visible && listening) {
        window.removeEventListener("scroll", schedule);
        listening = false;
        schedule();
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ref, reducedMotion, manual]);

  useEffect(() => stopSweep, [stopSweep]);

  const play = useCallback(() => {
    if (reducedMotion) return;
    stopSweep();
    setManual(true);
    const sweep = createSweep({ maxWeek: HORIZON_WEEKS });
    sweeping.current = true;
    const tick = (now: number) => {
      const { week: w, done } = sweep.step(now);
      setWeek(normalizeWeek(w));
      if (done) {
        sweepFrame.current = 0;
        sweeping.current = false;
        reportCompletion(HORIZON_WEEKS, "sweep");
        return;
      }
      sweepFrame.current = requestAnimationFrame(tick);
    };
    sweepFrame.current = requestAnimationFrame(tick);
  }, [reducedMotion, stopSweep]);

  const reset = useCallback(() => {
    stopSweep();
    setManual(true);
    setWeek(HORIZON_WEEKS);
    reportCompletion(HORIZON_WEEKS, "reset");
  }, [stopSweep]);

  return { week: reducedMotion ? HORIZON_WEEKS : week, reducedMotion, play, reset };
}
