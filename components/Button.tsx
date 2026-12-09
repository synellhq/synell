import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";

type Common = {
  variant?: "primary" | "secondary";
  className?: string;
  children?: ReactNode;
};

type AnchorProps = Common &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof Common | "href"> & { href: string };

type NativeButtonProps = Common &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof Common> & { href?: undefined };

export type ButtonProps = AnchorProps | NativeButtonProps;

const base =
  "inline-flex items-center justify-center min-h-11 w-full sm:w-auto px-5 rounded-md font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-safe:transition-colors duration-(--dur-1) ease-(--ease-out) disabled:opacity-60 disabled:cursor-not-allowed";

const variants = {
  primary: "bg-brand text-white hover:bg-brand-hover active:bg-brand-pressed",
  secondary:
    "bg-card border border-brand text-brand hover:bg-brand-soft hover:text-brand-pressed active:border-brand-pressed active:text-brand-pressed",
};

export default function Button(props: ButtonProps) {
  const { variant = "primary", className = "", children } = props;
  const classes = `${base} ${variants[variant]} ${className}`.trim();

  if (props.href !== undefined) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { variant: _v, className: _c, href, children: _ch, ...rest } = props;
    if (/^(https?:|mailto:|tel:|#)/.test(href)) {
      return (
        <a href={href} className={classes} {...rest}>
          {children}
        </a>
      );
    }
    return (
      <Link href={href} className={classes} {...rest}>
        {children}
      </Link>
    );
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { variant: _v, className: _c, href: _h, children: _ch, type, ...rest } = props;
  return (
    <button type={type ?? "button"} className={classes} {...rest}>
      {children}
    </button>
  );
}
