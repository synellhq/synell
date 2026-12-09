import Link from "next/link";
import type { ReactNode } from "react";

type CardProps = {
  href?: string;
  className?: string;
  children?: ReactNode;
};

const base = "bg-card border border-border rounded-lg p-6";
const linked =
  "block motion-safe:transition duration-(--dur-2) ease-(--ease-out) hover:border-brand active:border-brand-pressed motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

export default function Card({ href, className = "", children }: CardProps) {
  if (href === undefined) {
    return <div className={`${base} ${className}`.trim()}>{children}</div>;
  }
  const classes = `${base} ${linked} ${className}`.trim();
  if (/^(https?:|mailto:|tel:|#)/.test(href)) {
    return (
      <a href={href} className={classes}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={classes}>
      {children}
    </Link>
  );
}
