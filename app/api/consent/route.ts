import { guardRequest } from "@/src/lib/request-guard";
import { buildConsentCookie, parseConsentChoice } from "@/src/lib/consent";

// Rendered per request: env is loaded lazily so `next build` never needs SITE_URL.
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const { env } = await import("@/src/lib/env");
  const g = await guardRequest(req, { methods: ["POST"] }, { SITE_URL: env.SITE_URL, NODE_ENV: env.NODE_ENV });
  if (g instanceof Response) return g;

  const parsed = parseConsentChoice(g.body);
  if (!parsed.ok) {
    return Response.json({ error: "Invalid input", fieldErrors: parsed.fieldErrors }, { status: 400 });
  }

  const { consent } = parsed.data;
  return Response.json(
    { ok: true, consent },
    {
      status: 200,
      headers: { "Set-Cookie": buildConsentCookie(consent, { secure: env.NODE_ENV === "production" }) },
    },
  );
}
