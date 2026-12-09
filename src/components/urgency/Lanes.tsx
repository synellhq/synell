import type { CSSProperties } from "react";
import { CHECKINS_PER_WEEK, HORIZON_WEEKS, type UrgencyResult } from "@/src/lib/urgency";
import Playhead, { countsByWeek } from "@/src/components/urgency/Playhead";

const MONTHS = [1, 2, 3, 4, 5, 6];
const TRANSITION = "top 200ms ease, left 200ms ease, height 200ms ease, width 200ms ease";
const MEMORY_CARD = "'How has it been?' — answered from memory";
const BRINGS_CARD = "Brings: focus by hours since dose, dose vs dose, sleep";

function pct(weeks: number): string {
  return `${(weeks / HORIZON_WEEKS) * 100}%`;
}

function at(weeks: number): CSSProperties {
  return { "--p": pct(weeks), transition: TRANSITION } as CSSProperties;
}

function span(from: number, to: number): CSSProperties {
  return { "--p": pct(from), "--s": pct(to - from), transition: TRANSITION } as CSSProperties;
}

// Vertical on phones (top/height), horizontal from sm (left/width).
const POINT = "absolute top-[var(--p)] sm:top-0 sm:left-[var(--p)]";
const SPAN =
  "absolute inset-x-0 top-[var(--p)] h-[var(--s)] sm:inset-x-auto sm:top-0 sm:left-[var(--p)] sm:h-full sm:w-[var(--s)]";

export default function Lanes({ result, week = HORIZON_WEEKS }: { result: UrgencyResult; week?: number }) {
  const { guesswork, daily } = result;
  const shownWeek = Number.isFinite(week) ? Math.min(HORIZON_WEEKS, Math.max(0, Math.round(week))) : HORIZON_WEEKS;
  const byWeek = countsByWeek(result, shownWeek);
  const reportVisits = daily.visits.filter((v) => v.bringsReport);
  const ticks = Array.from({ length: HORIZON_WEEKS * CHECKINS_PER_WEEK }, (_, i) => i);
  const bars = Array.from(
    { length: Math.max(0, HORIZON_WEEKS - daily.weeklySummaryFromWeek) },
    (_, i) => daily.weeklySummaryFromWeek + i,
  );

  return (
    <div
      role="group"
      aria-label="Comparison over 26 weeks: with guesswork, visits rely on memory between appointments; with daily data, a weekly summary and Dose Report come to each visit"
      className="w-full max-w-full rounded-md border border-border bg-card p-3 sm:p-4"
    >
      <div className="relative grid h-[560px] grid-cols-[3.5rem_1fr_1fr] gap-2 sm:h-auto sm:grid-cols-1 sm:gap-3">
        {/* Axis */}
        <div className="flex flex-col sm:block">
          <div aria-hidden="true" className="h-5 sm:hidden" />
          <div className="relative flex-1 border-l border-border sm:h-6 sm:flex-none sm:border-b sm:border-l-0">
            {MONTHS.map((m) => (
              <span
                key={m}
                style={at((m * HORIZON_WEEKS) / 6)}
                className={`absolute top-[var(--p)] -translate-y-full pl-1 text-[10px] leading-none text-muted sm:top-0 sm:left-[var(--p)] sm:translate-y-0 sm:-translate-x-full sm:pl-0 sm:pr-1`}
              >
                Month {m}
              </span>
            ))}
          </div>
        </div>

        {/* Lane 1: Guesswork */}
        <div className="flex min-w-0 flex-col text-ink sm:block">
          <p className="h-5 text-xs font-semibold sm:mb-1 sm:h-auto">Guesswork</p>
          <div className="relative flex-1 sm:h-32 sm:flex-none">
            {guesswork.gaps.map((g) => (
              <div key={`gap-${g.fromWeek}-${g.toWeek}`} style={span(g.fromWeek, g.toWeek)} className={SPAN}>
                <svg aria-hidden="true" className="absolute inset-0 h-full w-full text-ink/20" focusable="false">
                  <defs>
                    <pattern
                      id={`hatch-${g.fromWeek}-${g.toWeek}`}
                      width="6"
                      height="6"
                      patternUnits="userSpaceOnUse"
                      patternTransform="rotate(45)"
                    >
                      <line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" strokeWidth="1" />
                    </pattern>
                  </defs>
                  <rect width="100%" height="100%" fill={`url(#hatch-${g.fromWeek}-${g.toWeek})`} />
                </svg>
                <span className="relative block text-[9px] leading-tight text-muted">{g.label}</span>
              </div>
            ))}
            {guesswork.visitWeeks.map((w) => (
              <div key={`v-${w}`} style={at(w)} className={`${POINT} inset-x-0 sm:inset-x-auto sm:h-full`}>
                <span aria-hidden="true" className="absolute left-0 top-0 block h-0.5 w-full bg-ink sm:h-full sm:w-0.5" />
                <span className="absolute -top-3 right-0 max-w-full rounded-md border border-border bg-card px-1 text-[9px] leading-tight sm:top-auto sm:bottom-0 sm:right-auto sm:left-1 sm:w-24">
                  {MEMORY_CARD}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Lane 2: With daily data */}
        <div className="flex min-w-0 flex-col text-brand sm:block">
          <p className="h-5 text-xs font-semibold sm:mb-1 sm:h-auto">With daily data</p>
          <div className="relative flex-1 sm:h-32 sm:flex-none">
            {bars.map((w) => (
              <div
                key={`bar-${w}`}
                aria-hidden="true"
                style={span(w, w + 1)}
                className={`${SPAN} bg-brand-soft`}
              />
            ))}
            {ticks.map((i) => (
              <span
                key={`t-${i}`}
                aria-hidden="true"
                style={{ "--p": `${(i / (HORIZON_WEEKS * CHECKINS_PER_WEEK)) * 100}%`, transition: TRANSITION } as CSSProperties}
                className={`${POINT} block h-px w-2 bg-brand sm:h-2 sm:w-px`}
              />
            ))}
            <div style={at(daily.firstReportWeek)} className={`${POINT} inset-x-0 sm:inset-x-auto sm:h-full`}>
              <span aria-hidden="true" className="absolute left-0 top-0 block h-px w-full bg-brand sm:h-full sm:w-px" />
              <span className="absolute left-0 top-0 rounded-md bg-brand px-1 text-[10px] font-semibold leading-tight text-card">
                First Dose Report
              </span>
            </div>
            {reportVisits.map((v) => (
              <div key={`r-${v.week}`} style={at(v.week)} className={`${POINT} inset-x-0 sm:inset-x-auto`}>
                <span className="absolute -top-3 right-0 max-w-full rounded-md border border-brand bg-card px-1 text-[9px] leading-tight text-ink sm:top-auto sm:bottom-0 sm:right-auto sm:left-1 sm:w-24">
                  {BRINGS_CARD}
                </span>
              </div>
            ))}
          </div>
        </div>

        <Playhead week={shownWeek} />
      </div>
      <p className="mt-2 text-xs text-muted">
        {byWeek.visits} {byWeek.visits === 1 ? "visit" : "visits"} by week {shownWeek} · {byWeek.checkins} check-ins by
        week {shownWeek}
      </p>
    </div>
  );
}
