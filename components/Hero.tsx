import FocusChart from "@/components/FocusChart";
import WaitlistForm from "@/components/WaitlistForm";

export default function Hero() {
  return (
    <section className="band wrap flex min-h-[calc(100svh-4rem)] items-center">
      <div className="hero-enter grid w-full items-center gap-10 lg:grid-cols-2">
        <div className="min-w-0" style={{ "--i": 0 } as React.CSSProperties}>
          <h1 className="text-4xl font-semibold tracking-tight text-ink sm:text-5xl">
            Brain data your doctor can use.
          </h1>
          <p className="mt-4 text-lg text-muted">
            Starting with ADHD medication. A 60-second daily check turns into a one-page Dose Report you bring to your prescriber.
          </p>
          <p className="mt-3 text-base text-ink">
            About a minute a day, most days, for 4 weeks. Your first Dose Report after 4 weeks.
          </p>
          <div id="waitlist" className="mt-8">
            <WaitlistForm source="hero" />
          </div>
          <p className="mt-4 text-sm text-muted">
            Synell tracks focus and shows patterns; the prescriber decides.
          </p>
        </div>
        <div className="min-w-0 rounded-lg border border-border bg-card p-4" style={{ "--i": 1 } as React.CSSProperties}>
          <FocusChart />
        </div>
      </div>
    </section>
  );
}
