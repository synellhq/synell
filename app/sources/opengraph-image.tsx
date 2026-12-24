import { renderOg } from "@/src/lib/og";
import { SITE_ROUTES } from "@/src/lib/site";

const route = SITE_ROUTES.find((r) => r.path === "/sources")!;

export const alt = "Synell Sources: the research and references behind Synell.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return renderOg({ title: route.title, variant: "page" });
}
