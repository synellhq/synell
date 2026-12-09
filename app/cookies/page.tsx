import type { Metadata } from "next";
import LegalLayout, { LegalSection } from "@/src/components/LegalLayout";
import { cookieSections } from "@/src/content/cookies";
import { contactEmail, COOKIE_SECTIONS, LEGAL_LAST_UPDATED } from "@/src/lib/legal";
import { SITE_ROUTES } from "@/src/lib/site";

const route = SITE_ROUTES.find((r) => r.path === "/cookies")!;
const { description } = route;
const fullTitle = `${route.title} · Synell`;

export const metadata: Metadata = {
  title: route.title,
  description,
  alternates: { canonical: "/cookies" },
  openGraph: { title: fullTitle, description, url: "/cookies", siteName: "Synell", type: "website" },
  twitter: { card: "summary_large_image", title: fullTitle, description },
};

export default async function CookiesPage() {
  const { env } = await import("@/src/lib/env");
  const email = contactEmail(env.CONTACT_EMAIL);
  return (
    <LegalLayout title={route.title} updated={LEGAL_LAST_UPDATED} toc={COOKIE_SECTIONS}>
      {cookieSections(email).map((s) => (
        <LegalSection key={s.id} id={s.id} title={s.title}>
          {s.body}
        </LegalSection>
      ))}
    </LegalLayout>
  );
}
