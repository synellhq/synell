import { ImageResponse } from "next/og";
import { MARK_NOISE, MARK_STEADY, STROKE } from "@/src/lib/og";

// Brand mark as a PNG tile. No env, no fetch.

const palette = {
  brand: "#1F7A5C",
  white: "#FFFFFF",
  soft: "#D6EADF",
};

export function renderMarkIcon(px: number, opts: { maskable?: boolean } = {}) {
  const pad = Math.round(px * (opts.maskable ? 0.22 : 0.15));
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: pad,
          background: palette.brand,
          borderRadius: opts.maskable ? 0 : Math.round(px * 0.19),
        }}
      >
        <svg width="100%" height="100%" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
          <path d={MARK_NOISE} stroke={palette.white} {...STROKE} />
          <path d={MARK_STEADY} stroke={palette.soft} {...STROKE} />
        </svg>
      </div>
    ),
    { width: px, height: px },
  );
}
