import type { ReactNode } from "react";
import { LEGAL_LAST_UPDATED, TERMS_SECTIONS } from "@/src/lib/legal";

export type TermsSection = { id: string; title: string; body: ReactNode };

function Mail({ email }: { email: string }) {
  return (
    <a href={`mailto:${email}`} className="break-all text-ink underline underline-offset-4">
      {email}
    </a>
  );
}

// Bodies keyed by section id. Ids and titles come from TERMS_SECTIONS.
function bodies(email: string): Record<string, ReactNode> {
  return {
    "about-these-terms": (
      <p>
        These terms explain the rules for using the Synell website. By using the site you agree to them. If you
        don&apos;t agree, please don&apos;t use it.
      </p>
    ),
    "the-service-today": (
      <p>
        Synell is a pre-launch website. Today it lets you join a waitlist and sign up for an interview about
        how you manage attention and focus. The product itself is not available yet.
      </p>
    ),
    "not-medical-advice": (
      <>
        <p>
          Synell reports data. It does not diagnose, treat or recommend doses. Always talk to your prescriber
          about any decision on medication.
        </p>
        <p>
          In an emergency, call 911. If you or someone you know is in crisis, call or text 988.
        </p>
      </>
    ),
    "who-can-use-it": (
      <p>
        You must be 18 or older to use this site, or under 18 with a parent&apos;s permission.
      </p>
    ),
    "acceptable-use": (
      <>
        <p>When you use this site, please don&apos;t:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>scrape or copy the site in bulk;</li>
          <li>use automated tools to submit sign-ups or forms;</li>
          <li>attack, overload or try to break into the site or its services.</li>
        </ul>
      </>
    ),
    "our-content-and-sample-data": (
      <p>
        Sample reports on this site are illustrations, not real patients. The words, design and code on this site
        belong to Synell or its licensors. Please don&apos;t reuse them without asking.
      </p>
    ),
    "third-party-links": (
      <p>
        We link to the research we cite on our{" "}
        <a href="/sources" className="text-ink underline underline-offset-4">
          sources page
        </a>
        . We don&apos;t control other websites and aren&apos;t responsible for what they say or do.
      </p>
    ),
    "disclaimers-and-limitation-of-liability": (
      <>
        <p>
          The site is provided &quot;as is&quot; and &quot;as available&quot;, without promises that it will always
          be accurate, complete or running.
        </p>
        <p>
          To the extent the law allows, Synell is not liable for any indirect or consequential loss that comes from
          using the site, or from relying on it instead of professional advice.
        </p>
      </>
    ),
    changes: (
      <p>
        We may update these terms. When we do, we will post the new version on this page and change the date below.
        Using the site after a change means you accept it.
      </p>
    ),
    "governing-law": <p>These terms are governed by the laws of the State of Hawaii, USA.</p>,
    contact: (
      <p>
        Questions about these terms go to <Mail email={email} />.
      </p>
    ),
    "last-updated": (
      <p>
        These terms were last updated on <time dateTime={LEGAL_LAST_UPDATED}>{LEGAL_LAST_UPDATED}</time>.
      </p>
    ),
  };
}

export function termsSections(email: string): TermsSection[] {
  const map = bodies(email);
  return TERMS_SECTIONS.map((s) => ({ id: s.id, title: s.title, body: map[s.id] ?? null }));
}
