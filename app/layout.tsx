import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Synell",
  description: "Synell is in development. Join the waitlist for early access.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="bg-bg text-fg antialiased">{children}</body>
    </html>
  );
}
