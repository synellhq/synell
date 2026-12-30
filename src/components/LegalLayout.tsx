import type { ReactNode } from "react";
import Section from "@/components/Section";

export type TocItem = { readonly id: string; readonly title: string };

// Shared layout for legal pages: title, updated date, a sticky table of contents and a
// 68ch reading column. Plain synchronous server component.
export default function LegalLayout({
  title,
  updated,
  toc,
  children,
}: {
  title: string;
  updated: string;
  toc: readonly TocItem[];
  children?: ReactNode;
}) {
  return (
    <Section id="legal" className="print:bg-white print:text-black">
      <h1 className="text-4xl font-semibold tracking-tight text-ink print:text-black">{title}</h1>
      <p className="mt-4 text-base text-muted print:text-black">
        Last updated <time dateTime={updated}>{updated}</time>
      </p>
      <div className="mt-12 grid grid-cols-1 gap-10 lg:grid-cols-12">
        <aside className="lg:col-span-4 print:hidden">
          <nav aria-label="On this page" className="lg:sticky lg:top-8 border-l border-brand pl-6">
            <p className="text-sm font-semibold uppercase tracking-wide text-muted">On this page</p>
            <ol className="mt-3 space-y-2 text-base">
              {toc.map((item) => (
                <li key={item.id}>
                  <a href={`#${item.id}`} className="text-ink underline-offset-4 hover:underline">
                    {item.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>
        <article className="lg:col-span-8 max-w-[68ch] min-w-0 break-words space-y-10 text-base text-ink print:bg-white print:text-black">
          {children}
        </article>
      </div>
    </Section>
  );
}

export function LegalSection({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  const headingId = id;
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="scroll-mt-24 text-2xl font-semibold text-ink print:text-black">
        <a href={`#${id}`} className="underline-offset-4 hover:underline">
          {title}
        </a>
      </h2>
      <div className="mt-3 space-y-3 text-base leading-relaxed">{children}</div>
    </section>
  );
}
