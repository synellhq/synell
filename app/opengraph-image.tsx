import { renderOg } from "@/src/lib/og";

export const alt = "Synell: Brain data your doctor can use.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return renderOg({ title: "Brain data your doctor can use.", variant: "home" });
}
