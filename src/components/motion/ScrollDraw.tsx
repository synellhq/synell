"use client";

import { useEffect, useRef } from "react";
import { drawOffset } from "@/src/lib/motion/draw";

export default function ScrollDraw() {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (typeof CSS !== "undefined" && CSS.supports("animation-timeline: view()")) return;
    if (typeof window.matchMedia !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (typeof IntersectionObserver === "undefined") return;
    const parent = ref.current?.parentElement;
    if (!parent) return;
    const paths = Array.from(parent.querySelectorAll<SVGPathElement>("path.draw-line"));
    if (paths.length === 0) return;

    let raf = 0;
    let listening = false;
    const visible = new Set<Element>();

    const update = () => {
      raf = 0;
      for (const path of paths) {
        path.style.strokeDashoffset = String(
          drawOffset(path.getBoundingClientRect(), window.innerHeight),
        );
      }
    };
    const onScroll = () => {
      if (raf === 0) raf = requestAnimationFrame(update);
    };

    update();

    const observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) visible.add(e.target);
        else visible.delete(e.target);
      }
      if (visible.size > 0 && !listening) {
        window.addEventListener("scroll", onScroll, { passive: true });
        listening = true;
        onScroll();
      } else if (visible.size === 0 && listening) {
        window.removeEventListener("scroll", onScroll);
        listening = false;
      }
    });
    for (const path of paths) observer.observe(path);

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      if (raf !== 0) cancelAnimationFrame(raf);
      for (const path of paths) path.style.strokeDashoffset = "";
    };
  }, []);

  return <span ref={ref} hidden aria-hidden="true" />;
}
