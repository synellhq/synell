"use client";

import { useEffect, useRef, useState } from "react";
import Button from "@/components/Button";
import { track } from "@/src/lib/client/track";
import { Lockup } from "@/src/components/brand/Logo";

const LINKS = [
  { label: "How it works", href: "#how-it-works" },
  { label: "Dose Report", href: "#dose-report" },
  { label: "For parents", href: "#parents" },
  { label: "FAQ", href: "#faq" },
];

export default function Nav() {
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    menuRef.current?.querySelector<HTMLElement>("a[href]")?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
        return;
      }
      if (e.key !== "Tab") return;
      const menu = menuRef.current;
      const toggle = toggleRef.current;
      if (!menu || !toggle) return;
      const cycle = [
        toggle,
        ...Array.from(menu.querySelectorAll<HTMLElement>("a[href], button, input")),
      ].filter(
        (el) => !el.hasAttribute("disabled") && el.getClientRects().length > 0,
      );
      if (cycle.length === 0) return;
      const first = cycle[0];
      const last = cycle[cycle.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = active !== null && cycle.includes(active);
      if (!inside) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    const mql = window.matchMedia("(min-width: 768px)");
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) setOpen(false);
    };

    document.addEventListener("keydown", onKeyDown);
    mql.addEventListener("change", onChange);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      mql.removeEventListener("change", onChange);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  const onWaitlistClick = () => track("cta_click", { label: "nav" });

  const linkClass =
    "inline-flex min-h-11 min-w-11 items-center text-ink hover:text-brand-hover active:text-brand-pressed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-safe:transition-colors duration-(--dur-1) ease-(--ease-out)";

  return (
    <header className="relative z-50 border-b border-border bg-surface">
      <div className="wrap relative z-50 flex items-center justify-between gap-4 bg-surface py-2">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className={linkClass}>
          <Lockup className="h-6 w-auto" title="synell" />
        </a>
        <ul className="hidden items-center gap-6 md:flex">
          {LINKS.map((l) => (
            <li key={l.href}>
              <a href={l.href} className={linkClass}>
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          <Button href="#waitlist" variant="primary" className="w-auto" onClick={onWaitlistClick}>
            Join the waitlist
          </Button>
          <button
            ref={toggleRef}
            type="button"
            className="inline-flex min-h-11 min-w-11 items-center justify-center text-ink hover:text-brand-hover active:text-brand-pressed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-safe:transition-colors duration-(--dur-1) ease-(--ease-out) md:hidden"
            aria-label="Menu"
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((o) => !o)}
          >
            Menu
          </button>
        </div>
      </div>
      {open && (
        <div
          ref={menuRef}
          id="mobile-menu"
          className="fixed inset-0 z-40 overflow-y-auto bg-surface pt-20 md:hidden"
        >
          <div className="wrap flex flex-col gap-2">
            <ul className="flex flex-col">
              {LINKS.map((l) => (
                <li key={l.href}>
                  <a
                    href={l.href}
                    className={`${linkClass} w-full`}
                    onClick={() => setOpen(false)}
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="inline-flex min-h-11 min-w-11 items-center text-muted hover:text-brand-hover active:text-brand-pressed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-safe:transition-colors duration-(--dur-1) ease-(--ease-out)"
              onClick={() => {
                setOpen(false);
                toggleRef.current?.focus();
              }}
            >
              Close menu
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
