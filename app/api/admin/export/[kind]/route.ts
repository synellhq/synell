import { requireAdmin } from "@/src/lib/auth";
import { eventsSummaryCsv, interviewsCsv, waitlistCsv } from "@/src/lib/admin";
import { summary } from "@/src/lib/analytics";

// Rendered per request: env and the store are loaded lazily so `next build` never needs SITE_URL.
// GET-only download link, so no guardRequest; requireAdmin protects it.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function withNoStore(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(res.body, { status: res.status, headers });
}

function json(data: unknown, status: number): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }): Promise<Response> {
  await import("@/src/lib/env");
  const auth = await requireAdmin(req);
  if (auth instanceof Response) return withNoStore(auth);

  const { kind } = await params;
  if (kind !== "waitlist.csv" && kind !== "interviews.csv" && kind !== "events.csv") {
    return json({ error: "Not found" }, 404);
  }

  const { getStore } = await import("@/src/lib/store");
  const store = await getStore();

  let csv: string;
  switch (kind) {
    case "waitlist.csv":
      csv = await waitlistCsv(store);
      break;
    case "interviews.csv":
      csv = await interviewsCsv(store);
      break;
    case "events.csv":
      csv = eventsSummaryCsv(await summary(store, { days: 30 }));
      break;
  }

  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${kind}"`,
      "Cache-Control": "no-store",
    },
  });
}
