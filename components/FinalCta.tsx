import Section from "@/components/Section";
import WaitlistForm from "@/components/WaitlistForm";

export default function FinalCta() {
  return (
    <Section id="join" split="7-5">
      <div className="min-w-0 md:col-span-7">
        <h2 className="text-3xl font-semibold text-ink">Join the waitlist</h2>
        <p className="mt-4 max-w-2xl text-base text-muted">We&apos;ll email you once when Synell opens. Nothing else.</p>
      </div>
      <div className="min-w-0 md:col-span-5">
        <WaitlistForm source="final" />
      </div>
    </Section>
  );
}
