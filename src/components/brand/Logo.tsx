// Synell logo as inline SVG. Geometry and colours match public/brand/*.svg.
// See docs/BRAND-ASSETS.md for usage rules.

const INK = "#16181D";
const SURFACE = "#F7F7F5";
const BRAND = "#1F7A5C";

const MARK_NOISE = "M2 12 L4 7 L6 16 L8 9 L10 14 L12 12";
const MARK_STEADY = "M12 12 H22";
const WORDMARK =
  "M8 9.5 C7 8 3 8 3 10.5 C3 13 8 12.5 8 15.5 C8 18 3.5 18 2 16.5 M11 8 L14.5 15 M18 8 L13 22 M21 18 V8 M21 12 C21 8 28 8 28 12 V18 M31 13 H38 C38 8 31 8 31 13 C31 18 37 18.5 38 16 M42 4 V18 M46 4 V18";

const MARK_VIEWBOX = "0 0 24 24";
const WORDMARK_VIEWBOX = "0 0 50 24";
const LOCKUP_VIEWBOX = "0 0 80 24";
const LOCKUP_WORDMARK_OFFSET = "translate(30 0)";

const STROKE = {
  fill: "none",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export type LogoProps = {
  className?: string;
  inverse?: boolean;
  title?: string;
};

function inkFor(inverse?: boolean) {
  return inverse ? SURFACE : INK;
}

function MarkPaths({ inverse }: { inverse?: boolean }) {
  return (
    <>
      <path d={MARK_NOISE} stroke={inkFor(inverse)} {...STROKE} />
      <path d={MARK_STEADY} stroke={BRAND} {...STROKE} />
    </>
  );
}

function WordmarkPath({ inverse }: { inverse?: boolean }) {
  return <path d={WORDMARK} stroke={inkFor(inverse)} {...STROKE} />;
}

export function Mark({ className, inverse, title = "Synell" }: LogoProps) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={MARK_VIEWBOX} role="img" className={className}>
      <title>{title}</title>
      <MarkPaths inverse={inverse} />
    </svg>
  );
}

export function Wordmark({ className, inverse, title = "Synell" }: LogoProps) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={WORDMARK_VIEWBOX} role="img" className={className}>
      <title>{title}</title>
      <WordmarkPath inverse={inverse} />
    </svg>
  );
}

export function Lockup({ className, inverse, title = "Synell" }: LogoProps) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={LOCKUP_VIEWBOX} role="img" className={className}>
      <title>{title}</title>
      <g>
        <MarkPaths inverse={inverse} />
      </g>
      <g transform={LOCKUP_WORDMARK_OFFSET}>
        <WordmarkPath inverse={inverse} />
      </g>
    </svg>
  );
}
