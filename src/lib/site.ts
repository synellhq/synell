export type SiteRoute = {
  path: string;
  title: string;
  description: string;
  live: boolean;
};

export const SITE_ROUTES: readonly SiteRoute[] = [
  {
    path: "/",
    title: "Synell",
    description:
      "Brain data your doctor can use. Starting with ADHD medication. A 60-second daily check turns into a one-page Dose Report you bring to your prescriber.",
    live: true,
  },
  {
    path: "/sources",
    title: "Sources",
    description:
      "The research and references behind Synell, listed so you can read them yourself and take them to your prescriber.",
    live: true,
  },
  {
    path: "/about",
    title: "About Synell",
    description:
      "Who is building Synell and why: tracking daily focus so families and prescribers can see patterns instead of guessing.",
    live: true,
  },
  {
    path: "/privacy",
    title: "Privacy Policy",
    description:
      "How Synell collects, stores and protects your information, and the choices you have over your own data.",
    live: false,
  },
  {
    path: "/terms",
    title: "Terms of Use",
    description:
      "The terms for using Synell. Synell tracks and shows patterns; your prescriber makes the treatment decisions.",
    live: false,
  },
  {
    path: "/cookies",
    title: "Cookie Policy",
    description:
      "Which cookies Synell uses, what each one is for, and how you can manage or turn them off in your browser.",
    live: false,
  },
];

export const LIVE_ROUTES = SITE_ROUTES.filter((r) => r.live);

export function canonicalUrl(path: string, base: string): string {
  const b = base.replace(/\/+$/, "");
  const p = path.startsWith("/") ? path : `/${path}`;
  return p === "/" ? `${b}/` : `${b}${p}`;
}
