import type { ReactNode } from "react";
import { LEGAL_LAST_UPDATED, PRIVACY_SECTIONS } from "@/src/lib/legal";

export type PrivacySection = { id: string; title: string; body: ReactNode };

function Mail({ email }: { email: string }) {
  return (
    <a href={`mailto:${email}`} className="break-all text-ink underline underline-offset-4">
      {email}
    </a>
  );
}

// Bodies keyed by section id. Ids and titles come from PRIVACY_SECTIONS so the TOC,
// anchors and headings can't drift apart.
function bodies(email: string): Record<string, ReactNode> {
  return {
    "who-we-are": (
      <>
        <p>
          Synell is building a short daily brain check that turns into a one-page Dose Report for families and
          prescribers. We are pre-launch: this website collects waitlist sign-ups and interview requests while we
          build the first version.
        </p>
        <p>
          Questions about this policy or your data go to <Mail email={email} />.
        </p>
      </>
    ),
    "what-we-collect": (
      <>
        <p>We collect only what you give us through the forms on this site, plus analytics if you allow it:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong>Waitlist:</strong> your email address and, if you choose to give it, your role (for example
            parent or prescriber).
          </li>
          <li>
            <strong>Interview requests:</strong> your name, email address, role and age range.
          </li>
          <li>
            <strong>Analytics, only with your consent:</strong> the pages you view, the buttons you click and an
            anonymous visitor hash that rotates daily, so we can count visits without knowing who you are.
          </li>
        </ul>
        <p>
          We never collect health information through this website. Please don&apos;t send us any, including
          diagnoses, medication names or doses.
        </p>
      </>
    ),
    "what-we-dont-do": (
      <ul className="list-disc space-y-2 pl-6">
        <li>We don&apos;t sell your data.</li>
        <li>We don&apos;t show ads or share your data with advertisers.</li>
        <li>We don&apos;t track you across other websites.</li>
        <li>We don&apos;t use third-party analytics. Our analytics run on our own servers.</li>
      </ul>
    ),
    "why-and-legal-bases": (
      <>
        <p>
          <strong>Consent.</strong> We use your waitlist and interview details to contact you about Synell and to
          arrange interviews, because you asked us to. Analytics run only after you accept them.
        </p>
        <p>
          <strong>Legitimate interest.</strong> We keep short security logs (for example rate-limit counters) to
          protect the site from abuse.
        </p>
      </>
    ),
    "children-and-teens": (
      <>
        <p>
          This site is for parents and adults. Anyone under 18 should use it only with a parent&apos;s permission.
        </p>
        <p>
          We do not knowingly collect personal information from children under 13, in line with the US
          Children&apos;s Online Privacy Protection Act (COPPA). If we learn that we hold data from a child under
          13, we delete it. If you think this has happened, write to <Mail email={email} />.
        </p>
      </>
    ),
    "who-processes-it": (
      <>
        <p>We use a small number of service providers who process data on our behalf and only on our instructions:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>a hosting provider that runs this website;</li>
          <li>a database provider that stores form entries;</li>
          <li>an email provider that sends confirmation and interview emails.</li>
        </ul>
        <p>We will name each provider in this policy before launch.</p>
      </>
    ),
    "where-data-is-stored": (
      <p>
        Your data is stored in the United States (US). If you are outside the US, your data is transferred there
        when you use the forms.
      </p>
    ),
    "how-long": (
      <ul className="list-disc space-y-2 pl-6">
        <li>
          <strong>Waitlist:</strong> until launch plus 12 months, or until you ask us to delete it, whichever comes
          first.
        </li>
        <li>
          <strong>Interview requests:</strong> 12 months.
        </li>
        <li>
          <strong>Analytics:</strong> 13 months.
        </li>
      </ul>
    ),
    security: (
      <ul className="list-disc space-y-2 pl-6">
        <li>All traffic to this site is encrypted in transit (HTTPS).</li>
        <li>Access to stored data is limited to the founder.</li>
        <li>Forms and APIs are rate limited to block abuse.</li>
      </ul>
    ),
    "your-rights": (
      <>
        <p>You can ask us to:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>show you the data we hold about you (access);</li>
          <li>fix anything that is wrong (correction);</li>
          <li>delete your data (deletion);</li>
          <li>stop analytics or contact at any time (withdrawing consent).</li>
        </ul>
        <p>
          If you live in California, you have the right to know, delete and correct your personal information, and
          we do not sell or share it. If you live in the EEA or the UK, you also have the rights to restrict or
          object to processing, to data portability and to complain to your local data protection authority.
        </p>
        <p>
          To use any of these rights, email <Mail email={email} />. We reply within 30 days and won&apos;t treat
          you differently for asking.
        </p>
      </>
    ),
    cookies: (
      <p>
        We use only the cookies the site needs, plus analytics if you consent. See our{" "}
        <a href="/cookies" className="text-ink underline underline-offset-4">
          cookie notice
        </a>{" "}
        for the details and how to change your choice.
      </p>
    ),
    changes: (
      <p>
        If we change this policy, we will update it on this page and change the date below. If a change affects how
        we use data you have already given us, we will email you first.
      </p>
    ),
    "last-updated": (
      <p>
        This policy was last updated on <time dateTime={LEGAL_LAST_UPDATED}>{LEGAL_LAST_UPDATED}</time>.
      </p>
    ),
  };
}

export function privacySections(email: string): PrivacySection[] {
  const map = bodies(email);
  return PRIVACY_SECTIONS.map((s) => ({ id: s.id, title: s.title, body: map[s.id] ?? null }));
}
