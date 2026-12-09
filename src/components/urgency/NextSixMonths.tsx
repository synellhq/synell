"use client";

import { useMemo, useRef, useState } from "react";
import Section from "@/components/Section";
import Button from "@/components/Button";
import Cite from "@/components/Cite";
import Controls from "@/src/components/urgency/Controls";
import Lanes from "@/src/components/urgency/Lanes";
import { usePlayhead } from "@/src/components/urgency/Playhead";
import { getFact, type Fact, type FactId } from "@/src/lib/facts";
import { buildUrgency, DEFAULT_INPUT, DISCLAIMER, type UrgencyInput } from "@/src/lib/urgency";

export default function NextSixMonths() {
  const [input, setInput] = useState<UrgencyInput>({ ...DEFAULT_INPUT, cadence: "quarterly" });
  const result = useMemo(() => buildUrgency(input), [input]);
  const lanesRef = useRef<HTMLDivElement>(null);
  const { week, reducedMotion, play, reset } = usePlayhead(lanesRef);

  const facts = result.contextFactIds
    .map((id) => ({ id, fact: getFact(id) }))
    .filter((f): f is { id: FactId; fact: Fact } => f.fact !== undefined);

  const v = result.guesswork.visits;
  const w = result.guesswork.weekdaysBetweenVisits;
  const c = result.daily.checkins;
  const summary = `${v} visits in six months, about ${w} weekdays apart, and up to ${c} check-ins your prescriber can see.`;

  return (
    <Section id="next-six-months">
      <h2 className="text-3xl font-semibold tracking-tight text-ink">Your next six months</h2>
      <p className="mt-3 text-muted">
        Pick who it&apos;s for and how often you see the prescriber. See what the next 26 weeks look like with
        guesswork and with daily data.
      </p>
      <p className="mt-2 text-sm text-muted">{DISCLAIMER}</p>

      <div className="mt-8 grid gap-8 md:grid-cols-12">
        <div className="md:col-span-4">
          <Controls value={input} onChange={setInput} />
          <div className="mt-4 flex flex-wrap gap-3">
            {!reducedMotion && (
              <Button variant="secondary" className="motion-reduce:hidden" onClick={play}>
                Play six months
              </Button>
            )}
            <Button variant="secondary" onClick={reset}>
              Reset
            </Button>
          </div>
        </div>
        <div ref={lanesRef} className="md:col-span-8">
          <Lanes result={result} week={week} />
        </div>
      </div>

      <dl className="mt-10 grid gap-6 sm:grid-cols-3">
        <div>
          <dt className="sr-only">Visits</dt>
          <dd>
            <span className="text-4xl font-semibold tabular-nums text-ink">{result.guesswork.visits}</span>
            <span className="mt-1 block text-muted">visits in six months</span>
          </dd>
        </div>
        <div>
          <dt className="sr-only">Weekdays between visits</dt>
          <dd>
            <span className="text-4xl font-semibold tabular-nums text-ink">{result.guesswork.weekdaysBetweenVisits}</span>
            <span className="mt-1 block text-muted">weekdays between visits, on average</span>
          </dd>
        </div>
        <div>
          <dt className="sr-only">Check-ins</dt>
          <dd>
            <span className="text-4xl font-semibold tabular-nums text-ink">{result.daily.checkins}</span>
            <span className="mt-1 block text-muted">{result.daily.checkinsLabel}</span>
          </dd>
        </div>
      </dl>

      {facts.length > 0 && (
        <ul className="mt-8 space-y-2 text-sm text-muted">
          {facts.map(({ id, fact }) => (
            <li key={id}>
              {fact.text}
              <Cite id={id} />
            </li>
          ))}
        </ul>
      )}

      <p className="mt-10 text-xl font-semibold text-ink">Six months is a long time to guess.</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <Button href="#waitlist" data-source="interactive">
          Join the waitlist
        </Button>
        <Button href="#interviews" variant="secondary">
          Book a 20-minute interview
        </Button>
      </div>

      <p aria-live="polite" className="sr-only">
        {summary}
      </p>
    </Section>
  );
}
