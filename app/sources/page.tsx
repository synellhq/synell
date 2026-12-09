import type { Metadata } from "next";
import Section from "@/components/Section";
import { FACTS } from "@/src/lib/facts";
import { SITE_ROUTES } from "@/src/lib/site";

const route = SITE_ROUTES.find((r) => r.path === "/sources")!;
const { description } = route;
const fullTitle = `${route.title} · Synell`;

export const metadata: Metadata = {
  title: route.title,
  description,
  alternates: { canonical: "/sources" },
  openGraph: { title: fullTitle, description, url: "/sources", siteName: "Synell", type: "website" },
  twitter: { card: "summary_large_image", title: fullTitle, description },
};

export default function SourcesPage() {
  return (
    <Section id="sources">
      <h1 className="text-4xl font-semibold text-ink">Sources</h1>
      <p className="mt-4 max-w-2xl text-base text-muted">Every number on this site comes from one of these sources.</p>
      <ol className="mt-8 list-decimal space-y-6 pl-6">
        {FACTS.map((f) => (
          <li key={f.id} id={f.id} className="border-b border-border pb-6 text-base text-ink">
            <p>{f.citation}</p>
            <p>
              <a href={f.url} target="_blank" rel="noopener noreferrer" className="text-brand underline">
                View source
              </a>
            </p>
            <p className="text-sm text-muted">What we use it for: {f.use}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}
