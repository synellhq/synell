import { guardRequest } from "@/src/lib/request-guard";
import { adminCookie, requireAdmin } from "@/src/lib/auth";

// Rendered per request: env is loaded lazily so `next build` never needs SITE_URL.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const { env } = await import("@/src/lib/env");
  const g = await guardRequest(req, { methods: ["POST"] }, { SITE_URL: env.SITE_URL, NODE_ENV: env.NODE_ENV });
  if (g instanceof Response) return g;

  const auth = await requireAdmin(req);
  if (auth instanceof Response) return auth;

  const c = adminCookie(env.NODE_ENV);
  const attrs = [
    `${c.name}=`,
    `Path=${c.options.path}`,
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  ];
  if (c.options.secure) attrs.push("Secure");
  return Response.json(
    { ok: true },
    { status: 200, headers: { "Set-Cookie": attrs.join("; "), "Cache-Control": "no-store" } },
  );
}
