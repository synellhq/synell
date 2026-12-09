import type { Metadata } from "next";
import LegalLayout, { LegalSection } from "@/src/components/LegalLayout";
import { privacySections } from "@/src/content/privacy";
import { contactEmail, LEGAL_LAST_UPDATED, PRIVACY_SECTIONS } from "@/src/lib/legal";
import { SITE_ROUTES } from "@/src/lib/site";

const route = SITE_ROUTES.find((r) => r.path === "/privacy")!;
const { description } = route;
const fullTitle = `${route.title} · Synell`;

export const metadata: Metadata = {
  title: route.title,
  description,
  alternates: { canonical: "/privacy" },
  openGraph: { title: fullTitle, description, url: "/privacy", siteName: "Synell", type: "website" },
  twitter: { card: "summary_large_image", title: fullTitle, description },
};

export default async function PrivacyPage() {
  const { env } = await import("@/src/lib/env");
  const email = contactEmail(env.CONTACT_EMAIL);
  return (
    <LegalLayout title={route.title} updated={LEGAL_LAST_UPDATED} toc={PRIVACY_SECTIONS}>
      {privacySections(email).map((s) => (
        <LegalSection key={s.id} id={s.id} title={s.title}>
          {s.body}
        </LegalSection>
      ))}
    </LegalLayout>
  );
}
