import Hero from "@/components/Hero";
import Problem from "@/components/Problem";
import HowItWorks from "@/components/HowItWorks";
import DoseReport from "@/components/DoseReport";
import ForParents from "@/components/ForParents";
import Interviews from "@/components/Interviews";

export default function Home() {
  return (
    <main>
      <Hero />
      <Problem />
      <HowItWorks />
      <DoseReport />
      <ForParents />
      <Interviews />
    </main>
  );
}
