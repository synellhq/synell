import type { ReactNode } from "react";

// Sections are top-level blocks and must not be nested.
export default function Section({
  id,
  className = "",
  tone = "white",
  split,
  children,
}: {
  id?: string;
  className?: string;
  tone?: "white" | "surface";
  split?: "7-5" | "8-4";
  children?: ReactNode;
}) {
  const cls = ["band", tone === "surface" ? "band-surface" : "", className].filter(Boolean).join(" ");
  return (
    <section id={id} className={cls}>
      <div className="wrap">
        {split ? <div className="grid gap-8 md:grid-cols-12">{children}</div> : children}
      </div>
    </section>
  );
}
