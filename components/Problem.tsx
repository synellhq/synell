import Section from "@/components/Section";

const W = 560;
const H = 200;
const LEFT = 24;
const RIGHT = 536;
const VISIT_Y = 52;
const DAILY_Y = 108;
const TICK_Y = 158;
const VISIT_DAYS = [0, 10, 20];
const DAILY_DAYS = Array.from({ length: 21 }, (_, i) => i);
const WEEKS = [
  { label: "Week 1", day: 3.5 },
  { label: "Week 2", day: 10.5 },
  { label: "Week 3", day: 17.5 },
];

export default function Problem() {
  const step = (RIGHT - LEFT) / 20;

  return (
    <Section id="problem" tone="surface">
      <h2 className="text-3xl font-semibold text-ink">Dose changes today</h2>
      <p className="mt-4 max-w-2xl text-base text-muted">
        Today a dose change means months of trial and error, judged from memory at visits weeks apart.
      </p>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mt-8 h-auto w-full"
        role="img"
        aria-label="Sample comparison over three weeks: visits only gives 3 data points, daily data gives 21."
      >
        <text x={LEFT} y={VISIT_Y - 18} className="fill-ink text-[12px]">
          Visits only
        </text>
        <line x1={LEFT} y1={VISIT_Y} x2={RIGHT} y2={VISIT_Y} className="stroke-muted" strokeWidth={1} />
        {VISIT_DAYS.map((d) => (
          <circle key={d} cx={LEFT + d * step} cy={VISIT_Y} r={6} className="fill-ink" />
        ))}
        <text x={LEFT} y={DAILY_Y - 18} className="fill-ink text-[12px]">
          Daily data
        </text>
        <line x1={LEFT} y1={DAILY_Y} x2={RIGHT} y2={DAILY_Y} className="stroke-muted" strokeWidth={1} />
        {DAILY_DAYS.map((d) => (
          <circle key={d} cx={LEFT + d * step} cy={DAILY_Y} r={4} className="fill-brand" />
        ))}
        {WEEKS.map((w) => (
          <text
            key={w.label}
            x={LEFT + w.day * step}
            y={TICK_Y}
            textAnchor="middle"
            className="fill-muted text-[11px]"
          >
            {w.label}
          </text>
        ))}
        <text x={RIGHT} y={H - 12} textAnchor="end" className="fill-muted text-[12px]">
          Sample data
        </text>
      </svg>
    </Section>
  );
}
