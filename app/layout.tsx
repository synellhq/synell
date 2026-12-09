import type { Metadata } from "next";
import { Inter_Tight } from "next/font/google";
import { headers } from "next/headers";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import "./globals.css";

const interTight = Inter_Tight({
  subsets: ["latin"],
  variable: "--font-inter-tight",
  display: "swap",
});

const description =
  "ADHD treatment is guesswork. Synell gives it data. A 60-second daily brain check becomes a one-page Dose Report for your prescriber.";

export const metadata: Metadata = {
  // placeholder: replace with the real production domain
  metadataBase: new URL("https://synell.com"),
  title: "Synell",
  description,
  openGraph: {
    title: "Synell",
    description,
    siteName: "Synell",
    type: "website",
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: "Synell",
    description,
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Reading headers makes pages render dynamically so Next stamps the CSP nonce.
  await headers();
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
        <div id="main" tabIndex={-1}>
          {children}
        </div>
        <Footer />
      </body>
    </html>
  );
}
