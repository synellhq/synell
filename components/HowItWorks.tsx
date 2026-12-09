import Section from "@/components/Section";

const STEPS = [
  {
    title: "60-second check",
    body: "A short brain check, morning and afternoon: reaction speed, working memory, impulse control.",
  },
  {
    title: "Watch + one-tap dose",
    body: "Add sleep and heart rate from Apple Watch or WHOOP (optional), and tap once to log each dose.",
  },
  {
    title: "Dose Report",
    body: "After 2-3 weeks, one page brings your prescriber focus by hours since dose, dose vs dose, mood, appetite and sleep.",
  },
];

function CheckMock() {
  return (
    <div aria-hidden="true" className="rounded-[8px] border border-border bg-surface p-4">
      <p className="text-sm font-semibold text-ink">Reaction check</p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="h-10 rounded-[6px] border border-border bg-brand-soft" />
        <div className="h-10 rounded-[6px] border border-border bg-brand" />
        <div className="h-10 rounded-[6px] border border-border bg-brand-soft" />
      </div>
      <div className="mt-3 h-2 w-full rounded-[6px] bg-brand-soft">
        <div className="h-2 w-1/2 rounded-[6px] bg-brand" />
      </div>
      <p className="mt-2 text-xs text-muted">Sample data</p>
    </div>
  );
}

function DoseMock() {
  return (
    <div aria-hidden="true" className="rounded-[8px] border border-border bg-surface p-4">
      <div className="rounded-[8px] bg-brand px-4 py-3 text-center text-sm font-semibold text-surface">
        Log dose
      </div>
      <ul className="mt-3 text-xs text-muted">
        <li className="flex justify-between border-b border-border py-1">
          <span>Logged 8:05</span>
          <span className="text-ink">Morning</span>
        </li>
        <li className="flex justify-between py-1">
          <span>Sleep + heart rate</span>
          <span className="text-ink">Synced</span>
        </li>
      </ul>
    </div>
  );
}

function ReportMock() {
  const bars = [30, 55, 80, 60, 40, 70, 90];
  return (
    <div aria-hidden="true" className="rounded-[8px] border border-border bg-surface p-4">
      <p className="text-sm font-semibold text-ink">Dose Report</p>
      <div className="mt-3 flex h-20 items-end gap-1.5">
        {bars.map((h, i) => (
          <div
            key={i}
            className={i % 2 === 0 ? "w-full rounded-[6px] bg-brand-soft" : "w-full rounded-[6px] bg-brand"}
            style={{ height: `${h}%` }}
          />
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">Sample data</p>
    </div>
  );
}

const MOCKS = [CheckMock, DoseMock, ReportMock];

export default function HowItWorks() {
  return (
    <Section id="how-it-works">
      <h2 className="text-3xl font-semibold text-ink">How Synell works</h2>
      <p className="mt-4 max-w-2xl text-base text-muted">
        Synell tracks a daily check and shows patterns in one report for your prescriber.
      </p>
      <ol className="mt-8 grid gap-6 md:grid-cols-3">
        {STEPS.map((s, i) => {
          const Mock = MOCKS[i];
          return (
            <li key={s.title} className="rounded-[8px] border border-border bg-surface p-5">
              <span className="text-sm font-semibold text-brand">{i + 1}</span>
              <h3 className="mt-1 text-lg font-semibold text-ink">{s.title}</h3>
              <p className="mt-2 text-base text-muted">{s.body}</p>
              <div className="mt-4">
                <Mock />
              </div>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
