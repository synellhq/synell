import { ImageResponse } from "next/og";
import { linearScale, seriesToPath } from "@/src/lib/chart";
import { SAMPLE_REPORT } from "@/src/lib/sample-report";

// Shared Open Graph image generator. Runs offline with the font bundled in next/og.

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";

const palette = {
  surface: "#F7F7F5",
  ink: "#16181D",
  brand: "#1F7A5C",
  muted: "#6B6F76",
};

// Copied from src/components/brand/Logo.tsx (that Lockup renders a title, which satori can't handle).
export const MARK_NOISE = "M2 12 L4 7 L6 16 L8 9 L10 14 L12 12";
export const MARK_STEADY = "M12 12 H22";
const WORDMARK =
  "M8 9.5 C7 8 3 8 3 10.5 C3 13 8 12.5 8 15.5 C8 18 3.5 18 2 16.5 M11 8 L14.5 15 M18 8 L13 22 M21 18 V8 M21 12 C21 8 28 8 28 12 V18 M31 13 H38 C38 8 31 8 31 13 C31 18 37 18.5 38 16 M42 4 V18 M46 4 V18";
const LOCKUP_VIEWBOX = "0 0 80 24";
const LOCKUP_WORDMARK_OFFSET = "translate(30 0)";

export const STROKE = {
  fill: "none",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const LINE_W = 360;
const LINE_H = 140;

function focusLinePath(): string {
  const points = SAMPLE_REPORT.doses[0].series.map((p) => ({ x: p.hours, y: p.score }));
  const xs = points.map((p) => p.x);
  const x = linearScale([Math.min(...xs), Math.max(...xs)], [4, LINE_W - 4]);
  const y = linearScale([0, 100], [LINE_H - 4, 4]);
  return seriesToPath(points, x, y);
}

export function renderOg({ title, variant }: { title: string; variant: "home" | "page" }) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: 96,
          background: palette.surface,
        }}
      >
        <div style={{ display: "flex" }}>
          <svg width={400} height={120} viewBox={LOCKUP_VIEWBOX} xmlns="http://www.w3.org/2000/svg">
            <path d={MARK_NOISE} stroke={palette.ink} {...STROKE} />
            <path d={MARK_STEADY} stroke={palette.brand} {...STROKE} />
            <g transform={LOCKUP_WORDMARK_OFFSET}>
              <path d={WORDMARK} stroke={palette.ink} {...STROKE} />
            </g>
          </svg>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "space-between",
            marginTop: 40,
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: 96,
              fontWeight: 700,
              fontFamily: "Inter Tight, sans-serif",
              color: palette.ink,
              letterSpacing: -3,
              ...(variant === "home"
                ? { fontSize: 60, lineHeight: 1.1, flex: "1 1 0", minWidth: 0, marginRight: 32 }
                : {}),
            }}
          >
            {title}
          </div>
          {variant === "home" ? (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
              <svg
                width={LINE_W}
                height={LINE_H}
                viewBox={`0 0 ${LINE_W} ${LINE_H}`}
                xmlns="http://www.w3.org/2000/svg"
              >
                <path d={focusLinePath()} stroke={palette.brand} {...STROKE} strokeWidth={4} />
              </svg>
              <div style={{ display: "flex", fontSize: 24, color: palette.muted, marginTop: 8 }}>
                {SAMPLE_REPORT.loggedEffects.label}
              </div>
            </div>
          ) : null}
        </div>
        <div
          style={{
            display: "flex",
            width: 160,
            height: 12,
            background: palette.brand,
            marginTop: 32,
          }}
        />
      </div>
    ),
    { ...OG_SIZE },
  );
}
