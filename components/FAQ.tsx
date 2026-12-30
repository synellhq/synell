import Section from "@/components/Section";

const FAQS = [
  {
    q: "Is a diagnosis or a dose part of what Synell does?",
    a: "No. Synell gives no diagnosis and no dosing advice. Synell reports data, the prescriber decides.",
  },
  {
    q: "Who sees my data?",
    a: "Your family decides. You choose whether to share the Dose Report with your prescriber. Your data is private.",
  },
  {
    q: "Can teens use Synell?",
    a: "If you're under 18, a parent or guardian must consent before you use Synell.",
  },
  {
    q: "What about my child's privacy?",
    a: "This website is for parents, caregivers and adults 18+. Please don't enter your child's name or details in any form. We only ask for your own contact details. If a child's details reach us by mistake, we delete them.",
  },
  {
    q: "Is Synell clinically validated?",
    a: "No. Synell is not clinically validated yet. It shows your own data and does not replace your prescriber.",
  },
  {
    q: "Is the 60-second check validated?",
    a: "Not yet. It's built on reaction-time measures that research shows change with ADHD medication in longer tests. We're testing the short version now and will publish what we find. Your prescriber decides; Synell shows patterns.",
  },
  {
    q: "Can Synell tell which dose is best?",
    a: "Not on its own. The check shows clearly when medication is working and when it wears off. Small differences between two doses take more data than a few weeks give, so the report shows which way the data leans and how sure it is. Your prescriber decides, together with what you see at home.",
  },
  {
    q: "Do I need a watch?",
    a: "No. Apple Watch or WHOOP sleep and heart-rate data is optional.",
  },
  {
    q: "When does Synell launch and what does it cost?",
    a: "The launch date and price are not set yet. Join the waitlist to hear first.",
  },
];

export default function FAQ() {
  return (
    <Section id="faq" tone="surface" split="8-4">
      <h2 className="min-w-0 text-3xl font-semibold text-ink md:col-span-4">Frequently asked questions</h2>
      <div className="min-w-0 divide-y divide-border border-y border-border md:col-span-8">
        {FAQS.map(({ q, a }) => (
          <details key={q} className="py-1">
            <summary className="flex min-h-11 cursor-pointer break-words items-center text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-brand">
              {q}
            </summary>
            <p className="pb-3 text-base break-words text-muted">{a}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}
