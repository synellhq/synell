import { randomBytes } from "node:crypto";
import { guardRequest } from "@/src/lib/request-guard";
import { adminCookie, signSession, verifyPassword } from "@/src/lib/auth";
import { rateLimit, RATE_LIMITS, TOO_MANY_REQUESTS } from "@/src/lib/rate-limit";
import { clientIpHash } from "@/src/lib/client-ip";

// Rendered per request: env is loaded lazily so `next build` never needs SITE_URL.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Per-process salt for the client IP hash used in the rate-limit key.
const salt = randomBytes(16).toString("hex");

const WRONG_PASSWORD = "Wrong password.";

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return (
    typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype
  );
}

export async function POST(req: Request): Promise<Response> {
  const { env, features } = await import("@/src/lib/env");
  const g = await guardRequest(req, { methods: ["POST"] }, { SITE_URL: env.SITE_URL, NODE_ENV: env.NODE_ENV });
  if (g instanceof Response) return g;

  const ip = clientIpHash(req.headers, { trustProxy: env.TRUST_PROXY, salt });
  const rl = await rateLimit(`adminLogin:${ip}`, RATE_LIMITS.adminLogin);
  if (!rl.ok) {
    return Response.json(
      { error: TOO_MANY_REQUESTS },
      { status: 429, headers: { "Retry-After": String(rl.retryAfter) } },
    );
  }

  const password = isPlainObject(g.body) ? g.body.password : undefined;
  if (!features.admin || !env.ADMIN_SESSION_SECRET || !verifyPassword(password, env.ADMIN_PASSWORD_HASH)) {
    return Response.json({ error: WRONG_PASSWORD }, { status: 401 });
  }

  const c = adminCookie(env.NODE_ENV);
  const token = signSession(env.ADMIN_SESSION_SECRET);
  const attrs = [
    `${c.name}=${token}`,
    `Path=${c.options.path}`,
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${c.options.maxAge}`,
  ];
  if (c.options.secure) attrs.push("Secure");
  return Response.json(
    { ok: true },
    { status: 200, headers: { "Set-Cookie": attrs.join("; "), "Cache-Control": "no-store" } },
  );
}
