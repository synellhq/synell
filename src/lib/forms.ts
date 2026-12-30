// Framework-free form handlers for the waitlist and interview routes.
// No React, no env import: the routes pass everything in through FormDeps.
import { randomBytes } from "node:crypto";
import { clientIpHash } from "./client-ip";
import { consumeDaily } from "./caps";
import { RATE_LIMITS, TOO_MANY_REQUESTS, rateLimit } from "./rate-limit";
import { parseInterview, parseWaitlist } from "./validation";
import type { AgeRange as AgeSlug } from "./validation";
import type { AgeRange as AgeLabel } from "./interview-form";
import type { Store } from "./store/types";
import { sendConfirmation } from "./email";
import type { EmailSender } from "./email";

export type FormDeps = {
  store: Store;
  signupCap: number;
  trustProxy: boolean;
  ipSalt?: string;
  requestId?: string;
  now?: Date;
  log?: (...args: unknown[]) => void;
  email?: { sender: EmailSender; cap: number; siteUrl?: string };
};

const AGE_LABEL: Record<AgeSlug, AgeLabel> = {
  "under-12": "Under 12",
  "12-14": "12-14",
  "15-17": "15-17",
  "18-25": "18-25",
  "over-25": "Over 25",
};

const PROCESS_SALT = randomBytes(16).toString("hex");

type Preset = "waitlist" | "interview";

async function limited(req: Request, preset: Preset, deps: FormDeps): Promise<Response | null> {
  const salt = deps.ipSalt ?? PROCESS_SALT;
  const ip = clientIpHash(req.headers, { trustProxy: deps.trustProxy, salt });
  const cfg = RATE_LIMITS[preset];
  const r = await rateLimit(`${preset}:${ip}`, { limit: cfg.limit, windowMs: cfg.windowMs });
  if (r.ok) return null;
  return Response.json(
    { error: TOO_MANY_REQUESTS },
    { status: 429, headers: { "Retry-After": String(r.retryAfter) } },
  );
}

function honeypotFilled(body: unknown): boolean {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return false;
  const c = (body as Record<string, unknown>).company;
  if (c === undefined || c === null) return false;
  return !(typeof c === "string" && c.trim() === "");
}

// Fire-and-forget: never awaited, never throws, never changes the response.
function confirm(kind: Preset, data: { name?: string; email: string }, deps: FormDeps): void {
  if (!deps.email) return;
  try {
    void sendConfirmation(kind, data, { ...deps.email, now: deps.now, log: deps.log }).catch(() => {});
  } catch {
    // ignore: email must never fail a form response
  }
}

const ok = (): Response => Response.json({ ok: true }, { status: 200 });

function failure(route: Preset, err: unknown, deps: FormDeps): Response {
  const requestId = deps.requestId ?? crypto.randomUUID();
  (deps.log ?? console.error)(`form_error route=${route} request=${requestId}`, err);
  return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

export async function handleWaitlist(req: Request, body: unknown, deps: FormDeps): Promise<Response> {
  try {
    const blocked = await limited(req, "waitlist", deps);
    if (blocked) return blocked;
    if (honeypotFilled(body)) return ok();
    const parsed = parseWaitlist(body);
    if (!parsed.ok) return Response.json({ error: "Invalid input", fieldErrors: parsed.fieldErrors }, { status: 400 });
    if (!(await consumeDaily("signup", deps.signupCap, deps.now))) return ok();
    await deps.store.addSignup({ email: parsed.data.email });
    confirm("waitlist", { email: parsed.data.email }, deps);
    return ok();
  } catch (err) {
    return failure("waitlist", err, deps);
  }
}

export async function handleInterview(req: Request, body: unknown, deps: FormDeps): Promise<Response> {
  try {
    const blocked = await limited(req, "interview", deps);
    if (blocked) return blocked;
    if (honeypotFilled(body)) return ok();
    const parsed = parseInterview(body);
    if (!parsed.ok) return Response.json({ error: "Invalid input", fieldErrors: parsed.fieldErrors }, { status: 400 });
    if (!(await consumeDaily("signup", deps.signupCap, deps.now))) return ok();
    const { name, email, role, ageRange } = parsed.data;
    await deps.store.addInterview({ name, email, role, ageRange: AGE_LABEL[ageRange] });
    confirm("interview", { name, email }, deps);
    return ok();
  } catch (err) {
    return failure("interview", err, deps);
  }
}
