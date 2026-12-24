import type { Metadata } from "next";
import LegalLayout, { LegalSection } from "@/src/components/LegalLayout";
import { termsSections } from "@/src/content/terms";
import { contactEmail, LEGAL_LAST_UPDATED, TERMS_SECTIONS } from "@/src/lib/legal";
import { SITE_ROUTES } from "@/src/lib/site";

const route = SITE_ROUTES.find((r) => r.path === "/terms")!;
const { description } = route;
const fullTitle = `${route.title} · Synell`;

export const metadata: Metadata = {
  title: route.title,
  description,
  alternates: { canonical: "/terms" },
  openGraph: { title: fullTitle, description, url: "/terms", siteName: "Synell", type: "website" },
  twitter: { card: "summary_large_image", title: fullTitle, description },
};

export default async function TermsPage() {
  const { env } = await import("@/src/lib/env");
  const email = contactEmail(env.CONTACT_EMAIL);
  return (
    <LegalLayout title={route.title} updated={LEGAL_LAST_UPDATED} toc={TERMS_SECTIONS}>
      {termsSections(email).map((s) => (
        <LegalSection key={s.id} id={s.id} title={s.title}>
          {s.body}
        </LegalSection>
      ))}
    </LegalLayout>
  );
}
