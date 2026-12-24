import type { Metadata } from "next";
import Button from "@/components/Button";
import Cite from "@/components/Cite";
import Section from "@/components/Section";
import { SITE_ROUTES } from "@/src/lib/site";

const route = SITE_ROUTES.find((r) => r.path === "/about")!;
const { description } = route;
const fullTitle = `${route.title} · Synell`;

export const metadata: Metadata = {
  title: route.title,
  description,
  alternates: { canonical: "/about" },
  openGraph: { title: fullTitle, description, url: "/about", siteName: "Synell", type: "website" },
  twitter: { card: "summary_large_image", title: fullTitle, description },
};

export default function AboutPage() {
  return (
    <Section id="about">
      <h1 className="text-4xl font-semibold tracking-tight text-ink">About Synell</h1>
      <p className="mt-4 max-w-2xl text-lg text-muted">
        Synell helps families and prescribers see how ADHD medication is working, day by day, instead of guessing
        between visits.
      </p>
      <div className="mt-12 grid gap-10 lg:grid-cols-12">
        <div className="lg:col-span-8 space-y-10">
          <div>
            <h2 className="text-2xl font-semibold text-ink">What we&apos;re building</h2>
            <p className="mt-3 text-muted">
              A 60-second daily brain check, done on a phone about five days a week. After four weeks the results
              become a one-page Dose Report your prescriber can read in a minute: focus by hours since dose, one dose
              against another, and sleep.
            </p>
          </div>
          <div>
            <h2 className="text-2xl font-semibold text-ink">Why it matters</h2>
            <p className="mt-3 text-muted">
              Finding the right ADHD medication and dose often takes several changes and several visits.
              <Cite id="F6" /> For children, those weeks run through school, sleep and family life.
              <Cite id="F7" /> Between appointments, decisions rest on memory. A few minutes of data each day gives
              that conversation something firmer to stand on.
            </p>
          </div>
          <div>
            <h2 className="text-2xl font-semibold text-ink">How we work</h2>
            <p className="mt-3 text-muted">
              Synell reports data; the prescriber decides. We give no diagnosis and no dosing advice. We collect only
              what the Dose Report needs, and every number on this site links to its source.
            </p>
          </div>
          <div>
            <h2 className="text-2xl font-semibold text-ink">Where we are</h2>
            <p className="mt-3 text-muted">
              Synell is in early development and is not clinically validated yet. We are talking with parents, adults
              with ADHD and prescribers to shape the first version.
            </p>
          </div>
        </div>
        <aside className="lg:col-span-4 border-l border-brand pl-6">
          <p className="text-muted">Want to follow along or help shape it?</p>
          <div className="mt-4 flex flex-col gap-3">
            <Button href="/#waitlist">Join the waitlist</Button>
            <Button href="/#interviews" variant="secondary">
              Book a 20-minute interview
            </Button>
          </div>
        </aside>
      </div>
    </Section>
  );
}
