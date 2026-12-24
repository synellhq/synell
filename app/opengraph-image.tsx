import { renderOg } from "@/src/lib/og";
import { SITE_ROUTES } from "@/src/lib/site";

const route = SITE_ROUTES.find((r) => r.path === "/")!;

export const alt = "Synell: ADHD treatment is guesswork. Synell gives it data.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return renderOg({ title: route.title, variant: "home" });
}
