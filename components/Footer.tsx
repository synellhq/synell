import { Lockup } from "@/src/components/brand/Logo";

const LINK =
  "inline-flex items-center min-h-11 text-muted underline hover:text-ink active:text-brand-pressed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-safe:transition-colors duration-(--dur-1) ease-(--ease-out)";

const COLUMNS = [
  {
    title: "Product",
    links: [
      { label: "How it works", href: "/#how-it-works" },
      { label: "Dose Report", href: "/#dose-report" },
      { label: "For parents", href: "/#for-parents" },
      { label: "FAQ", href: "/#faq" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About", href: "/about" },
      { label: "Sources", href: "/sources" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
      { label: "Cookies", href: "/cookies" },
    ],
  },
];

const GUARDRAIL =
  "Synell reports data. Your prescriber decides. Not a diagnosis or dosing tool. Not clinically validated yet.";

export default function Footer() {
  return (
    <footer className="border-t border-border">
      <div className="wrap grid gap-10 py-12 text-muted break-words md:grid-cols-12">
        <div className="md:col-span-5">
          <Lockup className="h-6 w-auto text-ink" />
          <p className="mt-4 max-w-sm">
            The measurement layer for the brain, starting with ADHD medication.
          </p>
        </div>
        <div className="grid gap-10 sm:grid-cols-3 md:col-span-7">
          {COLUMNS.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <h2 className="text-ink">{col.title}</h2>
              <ul className="mt-2">
                {col.links.map((l) => (
                  <li key={l.href}>
                    <a href={l.href} className={LINK}>
                      {l.label}
                    </a>
                  </li>
                ))}
                {col.title === "Legal" && (
                  <li>
                    <button type="button" data-cookie-settings className={LINK}>
                      Cookie settings
                    </button>
                  </li>
                )}
              </ul>
            </nav>
          ))}
        </div>
        <div className="border-t border-border pt-6 md:col-span-12">
          <p>{GUARDRAIL}</p>
          <p className="mt-2">&copy; 2026 Synell</p>
        </div>
      </div>
    </footer>
  );
}
