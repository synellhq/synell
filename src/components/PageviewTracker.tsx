"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { setConsent, track } from "@/src/lib/client/track";
import type { ConsentState } from "@/src/lib/consent";

export default function PageviewTracker({ consent }: { consent: ConsentState }) {
  const pathname = usePathname();
  const lastRef = useRef<string | null>(null);

  useEffect(() => {
    setConsent(consent);
  }, [consent]);

  useEffect(() => {
    if (lastRef.current === pathname) return;
    lastRef.current = pathname;
    track("pageview");
  }, [pathname]);

  return null;
}
