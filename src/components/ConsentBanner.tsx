"use client";

import { useEffect, useState } from "react";
import Button from "@/components/Button";
import { postJson } from "@/src/lib/client/post";
import { setConsent } from "@/src/lib/client/track";
import type { ConsentState, ConsentValue } from "@/src/lib/consent";

export default function ConsentBanner({ consent }: { consent: ConsentState }) {
  const [visible, setVisible] = useState(consent === "unset");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      const t = e.target;
      if (t instanceof Element && t.closest("[data-cookie-settings]")) {
        e.preventDefault();
        setVisible(true);
      }
    }
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  async function choose(value: ConsentValue) {
    setBusy(true);
    try {
      await postJson("/api/consent", { consent: value });
      setConsent(value);
      setVisible(false);
    } catch {
      // Keep the banner open; the visitor can try again.
    } finally {
      setBusy(false);
    }
  }

  if (!visible) return null;

  return (
    <div role="region" aria-label="Cookie consent" className="fixed inset-x-0 bottom-0 z-40 pb-4">
      <div className="wrap">
        <div className="w-full bg-card border border-border rounded-md p-4 text-base text-ink">
          <p>
            {"We'd like to count page visits to improve this site. No ads, no tracking across sites."}{" "}
            <a href="/cookies" className="text-brand underline">
              Cookie details
            </a>
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button variant="secondary" disabled={busy} onClick={() => choose("granted")}>
              Allow analytics
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => choose("denied")}>
              Decline
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
