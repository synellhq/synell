import { ImageResponse } from "next/og";

// These hexes mirror app/globals.css (@theme).
const palette = {
  surface: "#F7F7F5",
  ink: "#16181D",
  brand: "#1F7A5C",
  muted: "#6B6F76",
};

export const alt = "synell: ADHD treatment is guesswork. Synell gives it data.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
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
        <div
          style={{
            fontSize: 180,
            fontWeight: 700,
            color: palette.ink,
            letterSpacing: -6,
            display: "flex",
          }}
        >
          synell
        </div>
        <div
          style={{
            width: 120,
            height: 12,
            background: palette.brand,
            marginTop: 24,
            marginBottom: 40,
            display: "flex",
          }}
        />
        <div style={{ fontSize: 44, color: palette.muted, display: "flex" }}>
          ADHD treatment is guesswork. Synell gives it data.
        </div>
      </div>
    ),
    { ...size },
  );
}
