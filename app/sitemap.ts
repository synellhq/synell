import type { MetadataRoute } from "next";
import { LIVE_ROUTES, canonicalUrl } from "@/src/lib/site";

// Rendered per request: env is loaded lazily so `next build` never needs SITE_URL.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { env } = await import("@/src/lib/env");
  const lastModified = new Date();
  return LIVE_ROUTES.map((r) => ({
    url: canonicalUrl(r.path, env.SITE_URL),
    lastModified,
  }));
}
