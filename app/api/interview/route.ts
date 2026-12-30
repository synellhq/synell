import { guardRequest } from "@/src/lib/request-guard";
import { handleInterview } from "@/src/lib/forms";
import { createEmailSender } from "@/src/lib/email";

// Rendered per request: env and store are loaded lazily so `next build` never needs SITE_URL.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const { env } = await import("@/src/lib/env");
  const g = await guardRequest(req, { methods: ["POST"] }, { SITE_URL: env.SITE_URL, NODE_ENV: env.NODE_ENV });
  if (g instanceof Response) return g;

  const { getStore } = await import("@/src/lib/store");
  return handleInterview(req, g.body, {
    store: await getStore(),
    signupCap: env.SIGNUP_DAILY_CAP,
    trustProxy: env.TRUST_PROXY,
    requestId: crypto.randomUUID(),
    email: {
      sender: createEmailSender({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM }),
      cap: env.EMAIL_DAILY_CAP,
      siteUrl: env.SITE_URL,
    },
  });
}
