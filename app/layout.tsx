import type { Metadata, Viewport } from "next";
import { Inter_Tight } from "next/font/google";
import { headers } from "next/headers";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import ConsentBanner from "@/src/components/ConsentBanner";
import PageviewTracker from "@/src/components/PageviewTracker";
import { resolveConsent } from "@/src/lib/consent";
import { SITE_ROUTES } from "@/src/lib/site";
import "./globals.css";

const interTight = Inter_Tight({
  subsets: ["latin"],
  variable: "--font-inter-tight",
  display: "swap",
});

const HOME_TITLE = "Synell — Brain data your doctor can use";
const homeDescription = SITE_ROUTES.find((r) => r.path === "/")!.description;

// Rendered per request: env is loaded lazily so `next build` never needs SITE_URL.
export const dynamic = "force-dynamic";

export const viewport: Viewport = { themeColor: "#F7F7F5" };

export async function generateMetadata(): Promise<Metadata> {
  await headers();
  const { env } = await import("@/src/lib/env");
  return {
    metadataBase: new URL(env.SITE_URL),
    icons: { apple: "/apple-icon.png" },
    title: { default: "Synell — Brain data your doctor can use", template: "%s · Synell" },
    description: homeDescription,
    openGraph: {
      siteName: "Synell",
      type: "website",
      title: HOME_TITLE,
      description: homeDescription,
    },
    twitter: {
      card: "summary_large_image",
      title: HOME_TITLE,
      description: homeDescription,
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Reading headers makes pages render dynamically so Next stamps the CSP nonce.
  const h = await headers();
  const consent = resolveConsent(h);
  return (
    <html lang="en" data-kind="software" className={interTight.variable}>
      <body className="bg-surface text-ink font-sans antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 bg-card text-ink px-4 py-2 rounded-md"
        >
          Skip to content
        </a>
        <Nav />
        <main id="main" tabIndex={-1} className="outline-none">
          {children}
        </main>
        <Footer />
        <PageviewTracker consent={consent} />
        <ConsentBanner consent={consent} />
      </body>
    </html>
  );
}
