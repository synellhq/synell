import { guardRequest } from "@/src/lib/request-guard";
import { parseInterview } from "@/src/lib/validation";
import type { AgeRange as AgeSlug } from "@/src/lib/validation";
import type { AgeRange as AgeLabel } from "@/src/lib/interview-form";

// Rendered per request: env and store are loaded lazily so `next build` never needs SITE_URL.
export const dynamic = "force-dynamic";

const AGE_LABEL: Record<AgeSlug, AgeLabel> = {
  "under-12": "Under 12",
  "12-14": "12-14",
  "15-17": "15-17",
  "18-25": "18-25",
  "over-25": "Over 25",
};

export async function POST(req: Request): Promise<Response> {
  const { env } = await import("@/src/lib/env");
  const g = await guardRequest(req, { methods: ["POST"] }, { SITE_URL: env.SITE_URL, NODE_ENV: env.NODE_ENV });
  if (g instanceof Response) return g;

  const parsed = parseInterview(g.body);
  if (!parsed.ok) {
    return Response.json({ error: "Invalid input", fieldErrors: parsed.fieldErrors }, { status: 400 });
  }

  try {
    const { getStore } = await import("@/src/lib/store");
    const store = await getStore();
    const { name, email, role, ageRange } = parsed.data;
    await store.addInterview({ name, email, role, ageRange: AGE_LABEL[ageRange] });
    return Response.json({ ok: true }, { status: 200 });
  } catch {
    return Response.json({ error: "Something went wrong" }, { status: 500 });
  }
}
