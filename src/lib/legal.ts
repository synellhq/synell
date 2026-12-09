// Legal page constants and helpers. Pure TypeScript: no React, no env access.

export const LEGAL_LAST_UPDATED = "2026-12-09";

export const DEFAULT_CONTACT_EMAIL = "privacy@synell.example";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** The trimmed value when it is a valid email address, otherwise DEFAULT_CONTACT_EMAIL. */
export function contactEmail(value?: string | null): string {
  const v = typeof value === "string" ? value.trim() : "";
  return v && EMAIL_RE.test(v) ? v : DEFAULT_CONTACT_EMAIL;
}

export type LegalSection = { readonly id: string; readonly title: string };

/** Lowercase, [a-z0-9-] only; apostrophes are dropped so "don't" becomes "dont". */
export function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Builds unique slug ids for a list of titles (duplicates get -2, -3, ...). */
export function toSections(titles: readonly string[]): readonly LegalSection[] {
  const seen = new Map<string, number>();
  return titles.map((title) => {
    const base = slugify(title) || "section";
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { id: n === 1 ? base : `${base}-${n}`, title };
  });
}

export const PRIVACY_SECTIONS: readonly LegalSection[] = toSections([
  "Who we are",
  "What we collect",
  "What we don't do",
  "Why and legal bases",
  "Children and teens",
  "Who processes it",
  "Where data is stored",
  "How long",
  "Security",
  "Your rights",
  "Cookies",
  "Changes",
  "Last updated",
]);

export const TERMS_SECTIONS: readonly LegalSection[] = toSections([
  "About these terms",
  "The service today",
  "Not medical advice",
  "Who can use it",
  "Acceptable use",
  "Our content and sample data",
  "Third-party links",
  "Disclaimers and limitation of liability",
  "Changes",
  "Governing law",
  "Contact",
  "Last updated",
]);

export const COOKIE_SECTIONS: readonly LegalSection[] = toSections([
  "Cookies we set",
  "Analytics without cookies",
  "How to change your choice",
  "Changes",
  "Contact",
  "Last updated",
]);
