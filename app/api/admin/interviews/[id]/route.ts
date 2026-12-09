import { guardRequest } from "@/src/lib/request-guard";
import { requireAdmin } from "@/src/lib/auth";

// Rendered per request: env and the store are loaded lazily so `next build` never needs SITE_URL.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED = ["new", "contacted", "done"] as const;
type AllowedStatus = (typeof ALLOWED)[number];

function withNoStore(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(res.body, { status: res.status, headers });
}

function json(data: unknown, status: number): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function isAllowed(v: unknown): v is AllowedStatus {
  return typeof v === "string" && (ALLOWED as readonly string[]).includes(v);
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { env } = await import("@/src/lib/env");
  const g = await guardRequest(req, { methods: ["PATCH"] }, { SITE_URL: env.SITE_URL, NODE_ENV: env.NODE_ENV });
  if (g instanceof Response) return withNoStore(g);

  const auth = await requireAdmin(req);
  if (auth instanceof Response) return withNoStore(auth);

  const body: unknown = g.body;
  const status = body !== null && typeof body === "object" ? (body as { status?: unknown }).status : undefined;
  if (!isAllowed(status)) return json({ error: "Invalid status" }, 400);

  const { id } = await params;
  const { getStore } = await import("@/src/lib/store");
  const store = await getStore();
  const row = await store.updateInterviewStatus(id, status);
  if (!row) return json({ error: "Not found" }, 404);
  return json(row, 200);
}
