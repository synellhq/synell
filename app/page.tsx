import type { Metadata } from "next";
import { SITE_ROUTES } from "@/src/lib/site";
import Hero from "@/components/Hero";
import Problem from "@/components/Problem";
import NextSixMonths from "@/src/components/urgency/NextSixMonths";
import HowItWorks from "@/components/HowItWorks";
import DoseReport from "@/components/DoseReport";
import ForParents from "@/components/ForParents";
import ByTheNumbers from "@/src/components/sections/ByTheNumbers";
import Interviews from "@/components/Interviews";
import FAQ from "@/components/FAQ";
import FinalCta from "@/components/FinalCta";

const TITLE = "Synell — Brain data your doctor can use";
const description = SITE_ROUTES.find((r) => r.path === "/")!.description;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description,
  alternates: { canonical: "/" },
  openGraph: { title: TITLE, description, url: "/", siteName: "Synell", type: "website" },
  twitter: { card: "summary_large_image", title: TITLE, description },
};

export default function Home() {
  return (
    <main>
      <Hero />
      <Problem />
      <NextSixMonths />
      <HowItWorks />
      <DoseReport />
      <ForParents />
      <ByTheNumbers />
      <Interviews />
      <FAQ />
      <FinalCta />
    </main>
  );
}
