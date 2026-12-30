"use client";

import { useEffect, useRef } from "react";
import { progressFromRect } from "@/src/lib/motion/scroll-progress";
import { activeStep, railFill } from "@/src/lib/motion/rail";

export default function RailSync() {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (typeof CSS !== "undefined" && CSS.supports("animation-timeline: view()")) return;
    if (typeof window.matchMedia !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (typeof IntersectionObserver === "undefined") return;
    const section = ref.current?.closest("section");
    const ol = section?.querySelector<HTMLOListElement>("ol.rail-steps");
    if (!section || !ol) return;

    let raf = 0;
    let listening = false;

    const update = () => {
      raf = 0;
      const p = progressFromRect(section.getBoundingClientRect(), window.innerHeight);
      section.style.setProperty("--rail-fill", String(railFill(p)));
      ol.dataset.active = String(activeStep(p, ol.children.length || 3));
    };
    const onScroll = () => {
      if (raf === 0) raf = requestAnimationFrame(update);
    };

    update();

    const observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting && !listening) {
          window.addEventListener("scroll", onScroll, { passive: true });
          listening = true;
          onScroll();
        } else if (!e.isIntersecting && listening) {
          window.removeEventListener("scroll", onScroll);
          listening = false;
        }
      }
    });
    observer.observe(section);

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      if (raf !== 0) cancelAnimationFrame(raf);
      section.style.removeProperty("--rail-fill");
      delete ol.dataset.active;
    };
  }, []);

  return <span ref={ref} hidden aria-hidden="true" />;
}
