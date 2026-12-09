import Section from "@/components/Section";
import { getFact } from "@/src/lib/facts";
import type { Fact } from "@/src/lib/facts";

function Source({ fact }: { fact: Fact }) {
  return (
    <p className="mt-2 text-sm text-muted">
      Source: {fact.label}, {fact.year}{" "}
      <a
        href={fact.url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-brand underline"
      >
        {fact.label} ({fact.year})
      </a>
    </p>
  );
}

export default function ByTheNumbers() {
  const withFigure = (id: string): Fact | undefined => {
    const f = getFact(id);
    return f && f.figure ? f : undefined;
  };
  const lead = withFigure("F1");
  const rest = [withFigure("F6"), withFigure("F4"), withFigure("F11")].filter(
    (f): f is Fact => f !== undefined,
  );

  if (!lead && rest.length === 0) return null;

  return (
    <Section id="by-the-numbers">
      <h2 className="text-3xl font-semibold text-ink">ADHD by the numbers</h2>
      <div className="mt-8 grid gap-8 md:grid-cols-12">
        <div className="min-w-0 md:col-span-7">
          {lead ? (
            <>
              <p className="text-6xl md:text-8xl font-semibold tracking-tight text-ink tabular-nums leading-none break-words">
                {lead.figure}
              </p>
              <p className="mt-4 text-lg text-ink">{lead.text}</p>
              <Source fact={lead} />
            </>
          ) : null}
        </div>
        <div className="min-w-0 md:col-span-5">
          {rest.map((fact, i) => (
            <div
              key={fact.id}
              className={i === 0 ? "pb-6" : "border-t border-border py-6"}
            >
              <p className="text-4xl font-semibold text-ink tabular-nums break-words">
                {fact.figure}
              </p>
              <p className="mt-2 text-base text-ink">{fact.text}</p>
              <Source fact={fact} />
            </div>
          ))}
        </div>
      </div>
      <p className="mt-10 text-base text-ink">
        Getting the dose right matters. Synell measures it.
      </p>
      <a href="/sources" className="mt-2 inline-block text-brand underline">
        See the sources
      </a>
    </Section>
  );
}
