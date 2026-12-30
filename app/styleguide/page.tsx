import type { Metadata } from "next";
import Button from "@/components/Button";
import Card from "@/components/Card";
import Section from "@/components/Section";
import { Mark, Wordmark, Lockup } from "@/src/components/brand/Logo";

const SIZES = [
  { px: 16, cls: "h-4" },
  { px: 32, cls: "h-8" },
  { px: 64, cls: "h-16" },
  { px: 128, cls: "h-32" },
];

const VARIANTS = [
  { name: "Mark", C: Mark },
  { name: "Wordmark", C: Wordmark },
  { name: "Lockup", C: Lockup },
];

export const metadata: Metadata = {
  title: "Styleguide",
  robots: { index: false, follow: false },
};

export default function Styleguide() {
  return (
    <div>
      <Section className="py-12">
        <h1 className="text-4xl font-semibold tracking-tight">Synell styleguide</h1>
        <p className="mt-4 text-lg text-muted">
          The measurement layer for the brain, starting with ADHD medication.
        </p>
      </Section>

      <Section className="py-12">
        <h2 className="text-2xl font-semibold">Logo</h2>
        {VARIANTS.map(({ name, C }) => (
          <div key={name} className="mt-6">
            <h3 className="text-lg font-semibold">{name}</h3>
            <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex min-w-0 flex-wrap items-end gap-6 overflow-x-auto rounded-md border border-border bg-surface p-4 text-ink">
                {SIZES.map((s) => (
                  <div key={`${name}-light-${s.px}`}>
                    <C className={`${s.cls} w-auto`} />
                    <p className="mt-2 text-sm">{s.px}px</p>
                  </div>
                ))}
              </div>
              <div className="flex min-w-0 flex-wrap items-end gap-6 overflow-x-auto rounded-md border border-border bg-ink p-4 text-surface">
                {SIZES.map((s) => (
                  <div key={`${name}-dark-${s.px}`}>
                    <C inverse className={`${s.cls} w-auto`} />
                    <p className="mt-2 text-sm">{s.px}px</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
      </Section>

      <Section className="py-12">
        <h2 className="text-2xl font-semibold">Palette</h2>
        <ul className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
          <li>
            <div className="h-16 rounded-md border border-border bg-surface" />
            <p className="mt-2 text-sm">surface</p>
          </li>
          <li>
            <div className="h-16 rounded-md border border-border bg-ink" />
            <p className="mt-2 text-sm">ink</p>
          </li>
          <li>
            <div className="h-16 rounded-md border border-border bg-brand" />
            <p className="mt-2 text-sm">brand</p>
          </li>
          <li>
            <div className="h-16 rounded-md border border-border bg-brand-soft" />
            <p className="mt-2 text-sm">brand-soft</p>
          </li>
          <li>
            <div className="h-16 rounded-md border border-border bg-muted" />
            <p className="mt-2 text-sm">muted</p>
          </li>
          <li>
            <div className="h-16 rounded-md border border-border bg-card" />
            <p className="mt-2 text-sm">card</p>
          </li>
        </ul>
      </Section>

      <Section className="py-12">
        <h2 className="text-2xl font-semibold">Type scale</h2>
        <ul className="mt-6 space-y-3">
          <li className="text-sm">text-sm: Synell</li>
          <li className="text-base">text-base: Synell</li>
          <li className="text-lg">text-lg: Synell</li>
          <li className="text-2xl">text-2xl: Synell</li>
          <li className="text-4xl">text-4xl: Synell</li>
        </ul>
      </Section>

      <Section className="py-12">
        <h2 className="text-2xl font-semibold">Buttons</h2>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Button variant="primary" href="#waitlist">
            Join the waitlist
          </Button>
          <Button variant="secondary">Sign up for an interview</Button>
        </div>
      </Section>

      <Section className="py-12">
        <h2 className="text-2xl font-semibold">Card</h2>
        <div className="mt-6 max-w-sm">
          <Card href="#waitlist">
            <h3 className="text-lg font-semibold">Join the waitlist</h3>
            <p className="mt-2 text-muted">
              The measurement layer for the brain, starting with ADHD medication.
            </p>
          </Card>
        </div>
      </Section>
    </div>
  );
}
