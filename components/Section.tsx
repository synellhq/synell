import type { ReactNode } from "react";

// Sections are top-level blocks and must not be nested.
export default function Section({
  id,
  className = "",
  children,
}: {
  id?: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <section id={id} className={className || undefined}>
      <div className="wrap">{children}</div>
    </section>
  );
}
