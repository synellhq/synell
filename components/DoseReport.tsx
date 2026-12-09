import Section from "@/components/Section";
import { SAMPLE_REPORT, averageBand, checksLabel, leaningLabel } from "@/src/lib/sample-report";
import { linearScale, seriesToPath } from "@/src/lib/chart";
import ScrollDraw from "@/src/components/motion/ScrollDraw";

const W = 480;
const H = 300;
const TOP = 20;
const BOTTOM = 240;
const LEFT = 24;
const RIGHT = 460;
const TICKS = [0, 2, 4, 6, 8, 10];
const LINE_CLASSES = ["stroke-ink", "stroke-brand"];

function ReportHeader() {
  const h = SAMPLE_REPORT.header;
  return (
    <div className="min-w-0">
      <p className="text-lg font-semibold text-ink">{h.subject}</p>
      <p className="mt-1 text-base text-muted">
        {`${h.days} days · ${h.checksDone} of ${h.checksPlanned} checks`}
      </p>
    </div>
  );
}

function DoseChart() {
  const x = linearScale([0, 10], [LEFT, RIGHT]);
  const y = linearScale([0, 100], [BOTTOM, TOP]);
  const names = SAMPLE_REPORT.doses.map((d) => d.name).join(" and ");
  const base = SAMPLE_REPORT.baseline;
  const baseTop = y(base.high);
  const baseBottom = y(base.low);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full"
      role="img"
      aria-label={`Sample chart of focus score over hours after the dose for ${names}, with a shaded band for ${base.label}, ${base.low} to ${base.high}. Sample data, not real.`}
    >
      <rect
        x={LEFT}
        y={baseTop}
        width={RIGHT - LEFT}
        height={Math.max(0, baseBottom - baseTop)}
        className="fill-muted opacity-20"
      />
      <text
        x={x(5)}
        y={(baseTop + baseBottom) / 2 + 4}
        textAnchor="middle"
        className="fill-muted text-[11px]"
      >
        {base.label}
      </text>
      <line x1={LEFT} y1={BOTTOM} x2={RIGHT} y2={BOTTOM} className="stroke-muted" strokeWidth={1} />
      {SAMPLE_REPORT.doses.map((d, i) => {
        if (d.series.length < 2) return null;
        return (
          <path
            key={d.name}
            d={seriesToPath(
              d.series.map((p) => ({ x: p.hours, y: p.score })),
              x,
              y,
            )}
            fill="none"
            pathLength={1}
            className={`${LINE_CLASSES[i % LINE_CLASSES.length]} draw-line`}
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        );
      })}
      {TICKS.map((t) => (
        <text
          key={t}
          x={x(t)}
          y={BOTTOM + 18}
          textAnchor="middle"
          className="fill-muted text-[11px] tabular-nums"
        >
          {`${t} h`}
        </text>
      ))}
      {SAMPLE_REPORT.doses.map((d, i) => (
        <g key={d.name}>
          <line
            x1={LEFT + i * 110}
            y1={H - 14}
            x2={LEFT + i * 110 + 20}
            y2={H - 14}
            className={LINE_CLASSES[i % LINE_CLASSES.length]}
            strokeWidth={2.5}
          />
          <text x={LEFT + i * 110 + 26} y={H - 10} className="fill-muted text-[12px]">
            {d.name}
          </text>
        </g>
      ))}
    </svg>
  );
}

function HoursPanel() {
  return (
    <div className="min-w-0">
      <h3 className="text-base font-semibold text-ink">Focus by hours since dose</h3>
      <DoseChart />
      <ScrollDraw />
    </div>
  );
}

function WeeklyAverages() {
  return (
    <div className="min-w-0">
      <h3 className="text-base font-semibold text-ink">Dose vs dose</h3>
      <p className="mt-1 text-xs text-muted">
        Weekly average focus score. Shaded band shows how sure. Sample data.
      </p>
      <ul className="mt-3 space-y-3">
        {SAMPLE_REPORT.doses.map((d) => {
          const label = checksLabel(d.name, d.weekly.checks);
          const band = averageBand(d.weekly, SAMPLE_REPORT.minChecks);
          return (
            <li key={d.name} className="min-w-0">
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3">
                <p className="min-w-0 text-base text-ink">{label}</p>
                {band.thin ? null : (
                  <p className="text-sm tabular-nums text-muted">
                    {`range ${d.weekly.low}–${d.weekly.high}`}
                  </p>
                )}
              </div>
              {band.thin ? (
                <p className="text-sm text-muted">{SAMPLE_REPORT.thinDataNote}</p>
              ) : (
                <div className="mt-1 flex min-w-0 items-center gap-3">
                  <div
                    className="relative h-3 min-w-0 flex-1 rounded-[6px] bg-brand-soft"
                    role="img"
                    aria-label={`${label}: average ${d.weekly.mean}, range ${d.weekly.low} to ${d.weekly.high}`}
                  >
                    <div
                      data-range
                      className="absolute inset-y-0 rounded-[6px] bg-brand/40"
                      style={{ left: `${band.left}%`, width: `${band.width}%` }}
                    />
                    <div
                      className="absolute inset-y-0 w-0.5 bg-ink"
                      style={{ left: `${band.mean}%` }}
                    />
                  </div>
                  <span className="w-8 shrink-0 text-right tabular-nums text-ink">
                    {d.weekly.mean}
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-sm text-ink">
        {leaningLabel(SAMPLE_REPORT.doses[0], SAMPLE_REPORT.doses[1], SAMPLE_REPORT.minChecks)}
      </p>
    </div>
  );
}

function LoggedEffects() {
  const le = SAMPLE_REPORT.loggedEffects;
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-ink">Mood, appetite and sleep</h3>
        <span className="rounded-[8px] bg-brand-soft px-3 py-1 text-xs font-semibold text-ink">
          {le.label}
        </span>
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-xs tabular-nums">
          <caption className="pb-2 text-left text-xs text-muted">{le.caption}</caption>
          <thead>
            <tr className="border-b border-border">
              <td className="py-1 pr-1" />
              {le.hours.map((h) => (
                <th key={h} scope="col" className="px-1 py-1 font-semibold text-ink">
                  {`${h} h`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {le.rows.map((row) => (
              <tr key={row.name} className="border-b border-border">
                <th scope="row" className="py-1 pr-1 font-medium text-ink">
                  {row.name}
                </th>
                {row.ratings.map((v, i) => {
                  const h = le.hours[i];
                  if (v === null) {
                    return (
                      <td key={h} aria-label="not logged" className="px-1 py-1 text-muted">
                        –
                      </td>
                    );
                  }
                  const level = le.levels[v - 1];
                  const dot = v === le.levels.length ? "bg-brand" : "bg-brand-soft";
                  return (
                    <td
                      key={h}
                      aria-label={`${row.name} at ${h} h: ${level}`}
                      className="px-1 py-1 text-ink"
                    >
                      <span className="inline-flex items-center gap-1">
                        <span className={`inline-block h-2 w-2 rounded-full ${dot}`} />
                        {level}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ComparisonTable() {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-base">
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className="py-2 pr-4 font-semibold text-ink">
              Measure
            </th>
            {SAMPLE_REPORT.doses.map((d) => (
              <th key={d.name} scope="col" className="py-2 pr-4 font-semibold text-ink">
                {d.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {SAMPLE_REPORT.comparison.map((row) => (
            <tr key={row.label} className="border-b border-border">
              <th scope="row" className="py-2 pr-4 font-medium text-ink">
                {row.label}
              </th>
              <td className="py-2 pr-4 text-muted">{row.doseA}</td>
              <td className="py-2 pr-4 text-muted">{row.doseB}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SleepBars() {
  return (
    <div className="min-w-0">
      <h3 className="text-lg font-semibold text-ink">Sleep vs next-day score</h3>
      <ul className="mt-3 space-y-2">
        {SAMPLE_REPORT.sleep.map((s) => (
          <li key={s.sleepHours} className="flex items-center gap-3 text-base text-muted">
            <span className="w-14 shrink-0 tabular-nums">{`${s.sleepHours} h`}</span>
            <div className="h-3 min-w-0 flex-1 rounded-[6px] bg-brand-soft">
              <div
                className="h-3 rounded-[6px] bg-brand"
                style={{ width: `${Math.min(100, Math.max(0, s.nextDayScore))}%` }}
              />
            </div>
            <span className="w-8 shrink-0 text-right tabular-nums text-ink">{s.nextDayScore}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Questions() {
  if (SAMPLE_REPORT.questions.length === 0) return null;
  return (
    <div className="min-w-0">
      <h3 className="text-lg font-semibold text-ink">Questions to bring</h3>
      <ol className="mt-3 list-decimal space-y-2 pl-6 text-base text-ink">
        {SAMPLE_REPORT.questions.map((q) => (
          <li key={q}>{q}</li>
        ))}
      </ol>
    </div>
  );
}

function Disclaimer() {
  return <p className="text-sm text-muted">{SAMPLE_REPORT.disclaimer}</p>;
}

export default function DoseReport() {
  return (
    <Section id="dose-report">
      <h2 className="text-3xl font-semibold text-ink">The Dose Report</h2>
      <p className="mt-4 max-w-2xl text-base text-muted">
        One page to bring to the prescriber.
      </p>
      <div className="mt-8 rounded-[8px] border border-border bg-surface">
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
          <span className="text-base font-semibold text-ink">Dose Report</span>
          <span className="rounded-[8px] bg-brand-soft px-3 py-1 text-xs font-semibold text-ink">
            Sample report
          </span>
        </div>
        <div className="grid gap-6 p-5 md:grid-cols-2">
          <div className="min-w-0 space-y-4">
            <ReportHeader />
            <HoursPanel />
            <WeeklyAverages />
            <LoggedEffects />
          </div>
          <div className="min-w-0 space-y-6">
            <ComparisonTable />
            <SleepBars />
          </div>
          <div className="min-w-0 space-y-4 md:col-span-2">
            <Questions />
            <Disclaimer />
          </div>
        </div>
      </div>
    </Section>
  );
}
