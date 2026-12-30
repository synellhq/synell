import Section from "@/components/Section";
import { SAMPLE_REPORT } from "@/src/lib/sample-report";

type WeeklyTrend = { label: string; sentence: string; direction: string };

// Sample data for illustration only, not real.
const WEEKLY: WeeklyTrend[] = [
  { label: "Afternoon focus", sentence: "Held up a little better than last week.", direction: "Steadier" },
  { label: "Sleep", sentence: "A bit shorter on school nights.", direction: "Shorter" },
  { label: "Morning checks", sentence: "About the same as last week.", direction: "Same" },
];

export default function ForParents() {
  const h = SAMPLE_REPORT.header;
  return (
    <Section id="for-parents" tone="surface" split="7-5">
      <div className="min-w-0 md:col-span-7">
        <h2 className="text-3xl font-semibold text-ink">For parents</h2>
        <p className="mt-4 max-w-2xl text-base text-muted">
          Weekly trends in plain words, not charts.
        </p>
      </div>
      <div className="mx-auto w-[320px] max-w-full min-w-0 rounded-[10px] border border-border bg-card md:col-span-5">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <span className="min-w-0 text-base font-semibold text-ink">Parent view</span>
          <span className="shrink-0 rounded-[8px] bg-brand-soft px-3 py-1 text-xs font-semibold text-ink">
            Sample data
          </span>
        </div>
        <div className="space-y-4 p-4">
          <ul className="space-y-3">
            {WEEKLY.map((t) => (
              <li key={t.label} className="flex min-w-0 items-start justify-between gap-3 border-b border-border pb-3">
                <div className="min-w-0">
                  <p className="text-base font-semibold text-ink">{t.label}</p>
                  <p className="mt-1 text-sm text-muted">{t.sentence}</p>
                </div>
                <span className="shrink-0 rounded-[8px] bg-brand-soft px-2 py-1 text-xs font-semibold text-ink">
                  {t.direction}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">
            {`${h.checksDone} of ${h.checksPlanned} checks this week`}
          </p>
          <p className="text-base font-semibold text-ink">Synell reports data, the prescriber decides.</p>
          <p className="text-sm text-muted">{SAMPLE_REPORT.disclaimer}</p>
        </div>
      </div>
    </Section>
  );
}
