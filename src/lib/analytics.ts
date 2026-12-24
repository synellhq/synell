// Framework-free analytics: strict event validation, a daily-salted visitor hash,
// the events request handler and the admin summary.
// No React, no env import: the route passes everything in through EventDeps.
// The raw IP, the user agent, the query string, the hash and the referrer are never
// stored or logged. Only a salted hash of the IP and the coarse UA family feed the
// visitor hash.
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { resolveConsent } from "./consent";
import { consumeDaily as realConsumeDaily } from "./caps";
import type { CapKind } from "./caps";
import { clientIpHash } from "./client-ip";
import { RATE_LIMITS, TOO_MANY_REQUESTS, rateLimit as realRateLimit } from "./rate-limit";
import { SITE_ROUTES } from "./site";
import type { EventName, EventSummary, NewEvent, Store } from "./store/types";

/** Raw events older than this are rolled into hash-free daily totals and deleted. */
export const ANALYTICS_RAW_RETENTION_DAYS = 60;

const PUBLIC_PATHS: ReadonlySet<string> = new Set(SITE_ROUTES.map((r) => r.path));

export const EVENT_TYPES: readonly EventName[] = Object.freeze([
  "pageview",
  "cta_click",
  "waitlist_submitted",
  "interview_submitted",
  "interactive_completed",
  "sources_opened",
] as const);

export const CTA_LABELS = Object.freeze([
  "hero",
  "nav",
  "footer",
  "how_it_works",
  "dose_report",
  "for_parents",
  "faq",
  "sources",
  "about",
] as const);

export type CtaLabel = (typeof CTA_LABELS)[number];

export type EventPayload = { type: EventName; path: string; label?: CtaLabel };

export type ParseEventResult =
  | { ok: true; data: EventPayload }
  | { ok: false; fieldErrors: Record<string, string> };

const ALLOWED_KEYS = new Set(["type", "path", "label"]);
const MAX_PATH = 512;
const PATH_BASE = "http://x.invalid";

function safePathname(path: unknown): string | null {
  if (typeof path !== "string") return null;
  if (path.length === 0 || path.length > MAX_PATH) return null;
  if (path[0] !== "/" || path[1] === "/" || path[1] === "\\") return null;
  let url: URL;
  try {
    url = new URL(path, PATH_BASE);
  } catch {
    return null;
  }
  if (url.origin !== new URL(PATH_BASE).origin) return null;
  // Only public pages are tracked.
  return PUBLIC_PATHS.has(url.pathname) ? url.pathname : null;
}

export function parseEventPayload(input: unknown): ParseEventResult {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, fieldErrors: { body: "Expected an object" } };
  }
  const obj = input as Record<string, unknown>;
  const extra = Object.keys(obj).find((k) => !ALLOWED_KEYS.has(k));
  if (extra !== undefined) {
    return { ok: false, fieldErrors: { [extra]: "Unexpected field" } };
  }
  const fieldErrors: Record<string, string> = {};
  const type = obj.type;
  if (typeof type !== "string" || !(EVENT_TYPES as readonly string[]).includes(type)) {
    fieldErrors.type = "Unknown event type";
  }
  const path = safePathname(obj.path);
  if (path === null) fieldErrors.path = "Invalid path";
  let label: CtaLabel | undefined;
  if (obj.label !== undefined) {
    if (type !== "cta_click") {
      fieldErrors.label = "Label is only allowed on cta_click";
    } else if (typeof obj.label !== "string" || !(CTA_LABELS as readonly string[]).includes(obj.label)) {
      fieldErrors.label = "Unknown label";
    } else {
      label = obj.label as CtaLabel;
    }
  }
  if (Object.keys(fieldErrors).length > 0 || path === null) return { ok: false, fieldErrors };
  const data: EventPayload = { type: type as EventName, path };
  if (label !== undefined) data.label = label;
  return { ok: true, data };
}

export type UaFamily = "edge" | "opera" | "chrome" | "firefox" | "safari" | "other";

export function uaFamily(ua: string | null | undefined): UaFamily {
  if (!ua) return "other";
  if (ua.includes("Edg/")) return "edge";
  if (ua.includes("OPR/") || ua.includes("Opera")) return "opera";
  if (ua.includes("Chrome/") || ua.includes("CriOS/")) return "chrome";
  if (ua.includes("Firefox/") || ua.includes("FxiOS/")) return "firefox";
  if (ua.includes("Safari/")) return "safari";
  return "other";
}

function sha256hex(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

export function dailySalt(secret: string, now: Date): string {
  return createHmac("sha256", secret).update(now.toISOString().slice(0, 10)).digest("hex");
}

export function visitorHash(opts: {
  ip: string | null | undefined;
  ua: string | null | undefined;
  secret: string;
  now: Date;
}): string {
  const { ip, ua, secret, now } = opts;
  // A missing IP gets a fresh random stand-in so such visitors are never merged.
  const ipPart = !ip || ip === "unknown" ? randomUUID() : ip;
  return sha256hex(dailySalt(secret, now) + sha256hex(ipPart) + uaFamily(ua));
}

export type AnalyticsSummary = EventSummary & { conversion: number };

// conversion = waitlist submissions / unique visitors, clamped to [0, 1], 0 with no
// visitors. Submitters with no pageview still count as visitors: the store's
// uniqueVisitors counts distinct visitor hashes across all events, not just pageviews.
export async function summary(
  store: Pick<Store, "eventSummary">,
  opts: { days?: number } = {},
): Promise<AnalyticsSummary> {
  const s = await store.eventSummary({ days: opts.days ?? 30 });
  const visitors = s.uniqueVisitors;
  const ratio = visitors > 0 ? s.waitlistSubmitted / visitors : 0;
  const conversion = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  return { ...s, conversion };
}

type RateLimitFn = (
  key: string,
  opts: { limit: number; windowMs: number; now?: number },
) => Promise<{ ok: boolean; remaining: number; retryAfter: number }>;

export type EventDeps = {
  store: Pick<Store, "addEvent"> & Partial<Pick<Store, "pruneEvents">>;
  eventsCap: number;
  trustProxy: boolean;
  salt?: string;
  now?: Date;
  rateLimit?: RateLimitFn;
  consumeDaily?: (kind: CapKind, cap: number, now?: Date) => Promise<boolean>;
  log?: (...args: unknown[]) => void;
};

const PROCESS_SECRET = randomBytes(32).toString("hex");

// Picks the raw IP the same way client-ip.ts does. Only ever fed to visitorHash.
function pickRawIp(headers: Headers, trustProxy: boolean): string | null {
  if (trustProxy) {
    const first = (headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
    if (first) return first;
  }
  const real = (headers.get("x-real-ip") ?? "").trim();
  return real ? real : null;
}

const noContent = (): Response => new Response(null, { status: 204 });

// UTC day of the last prune started by this process; reset when a prune fails.
let lastPruneDay: string | null = null;

// Fire-and-forget: at most one prune per UTC day per process, never awaited.
function maybePrune(deps: EventDeps, now: Date): void {
  const store = deps.store;
  if (typeof store.pruneEvents !== "function") return;
  const day = now.toISOString().slice(0, 10);
  if (lastPruneDay === day) return;
  lastPruneDay = day;
  const fail = () => {
    if (lastPruneDay === day) lastPruneDay = null;
    (deps.log ?? console.error)("event_prune_error");
  };
  try {
    const cutoff = new Date(now.getTime() - ANALYTICS_RAW_RETENTION_DAYS * 86_400_000);
    Promise.resolve(store.pruneEvents(cutoff)).catch(fail);
  } catch {
    fail();
  }
}

export async function handleEvent(req: Request, body: unknown, deps: EventDeps): Promise<Response> {
  try {
    if (resolveConsent(req.headers) !== "granted") return noContent();

    const now = deps.now ?? new Date();
    const secret = deps.salt ?? PROCESS_SECRET;
    const limit = deps.rateLimit ?? realRateLimit;
    const consume = deps.consumeDaily ?? realConsumeDaily;

    const ipKey = clientIpHash(req.headers, { trustProxy: deps.trustProxy, salt: dailySalt(secret, now) });
    const r = await limit(`events:${ipKey}`, { ...RATE_LIMITS.events, now: now.getTime() });
    if (!r.ok) {
      return Response.json(
        { error: TOO_MANY_REQUESTS },
        { status: 429, headers: { "Retry-After": String(r.retryAfter) } },
      );
    }

    // Cap before validation on purpose: over-cap traffic is dropped without work.
    if (!(await consume("event", deps.eventsCap, now))) return noContent();

    const parsed = parseEventPayload(body);
    if (!parsed.ok) {
      return Response.json({ error: "Invalid input", fieldErrors: parsed.fieldErrors }, { status: 400 });
    }

    const { type, path, label } = parsed.data;
    const event: NewEvent = {
      type,
      path,
      visitorHash: visitorHash({
        ip: pickRawIp(req.headers, deps.trustProxy),
        ua: req.headers.get("user-agent"),
        secret,
        now,
      }),
    };
    if (label !== undefined) event.label = label;
    await deps.store.addEvent(event);
    maybePrune(deps, now);
    return noContent();
  } catch {
    (deps.log ?? console.error)("event_error");
    return noContent();
  }
}
