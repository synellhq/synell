import { ImageResponse } from "next/og";

// These hexes mirror app/globals.css (@theme).
const palette = {
  brand: "#1F7A5C",
  card: "#FFFFFF",
};

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: palette.brand,
          borderRadius: 6,
          color: palette.card,
          fontSize: 24,
          fontWeight: 700,
        }}
      >
        s
      </div>
    ),
    { ...size },
  );
}
