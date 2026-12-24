import Section from "@/components/Section";
import InterviewForm from "@/components/InterviewForm";

export default function Interviews() {
  return (
    <Section id="interviews" split="7-5">
      <div className="min-w-0 md:col-span-7">
      <h2 className="text-3xl font-semibold text-ink">Family interviews</h2>
      <p className="mt-4 max-w-2xl text-base text-muted">
        We&apos;re talking with parents of teens with ADHD, teens and young adults. It&apos;s a 20-minute call
        about how mornings, school days and medication check-ins work for you today.
      </p>
      <p className="mt-2 max-w-2xl text-base text-muted">Please don&apos;t share health details.</p>
      </div>
      <div className="min-w-0 md:col-span-5">
        <InterviewForm />
      </div>
    </Section>
  );
}
