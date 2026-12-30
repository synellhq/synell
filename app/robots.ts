import type { MetadataRoute } from "next";
import { canonicalUrl } from "@/src/lib/site";

// Rendered per request: env is loaded lazily so `next build` never needs SITE_URL.
export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const { env } = await import("@/src/lib/env");
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api"] },
    sitemap: canonicalUrl("/sitemap.xml", env.SITE_URL),
  };
}
