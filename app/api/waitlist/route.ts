import { guardRequest } from "@/src/lib/request-guard";
import { parseWaitlist } from "@/src/lib/validation";

// Rendered per request: env and store are loaded lazily so `next build` never needs SITE_URL.
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const { env } = await import("@/src/lib/env");
  const g = await guardRequest(req, { methods: ["POST"] }, { SITE_URL: env.SITE_URL, NODE_ENV: env.NODE_ENV });
  if (g instanceof Response) return g;

  const parsed = parseWaitlist(g.body);
  if (!parsed.ok) {
    return Response.json({ error: "Invalid input", fieldErrors: parsed.fieldErrors }, { status: 400 });
  }

  try {
    const { getStore } = await import("@/src/lib/store");
    const store = await getStore();
    await store.addSignup({ email: parsed.data.email });
    return Response.json({ ok: true }, { status: 200 });
  } catch {
    return Response.json({ error: "Something went wrong" }, { status: 500 });
  }
}
