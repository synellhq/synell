import { guardRequest } from "@/src/lib/request-guard";
import { handleEvent } from "@/src/lib/analytics";

// Rendered per request: env and store are loaded lazily so `next build` never needs SITE_URL.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const { env } = await import("@/src/lib/env");
  const g = await guardRequest(req, { methods: ["POST"] }, { SITE_URL: env.SITE_URL, NODE_ENV: env.NODE_ENV });
  if (g instanceof Response) return g;

  const { getStore } = await import("@/src/lib/store");
  return handleEvent(req, g.body, {
    store: await getStore(),
    eventsCap: env.EVENTS_DAILY_CAP,
    trustProxy: env.TRUST_PROXY,
    salt: env.ANALYTICS_SALT,
  });
}
