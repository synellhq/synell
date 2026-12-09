// Sliding-window rate limiting over an async RateLimitStore.
//
// The default store is in-memory only: state is per instance, resets on
// restart/redeploy and is not shared across instances. Swap it with
// setRateLimitStore for a shared backend.
// Per-IP keys are salted hashes supplied by the caller (clientIpHash from
// src/lib/client-ip.ts); this module never reads request headers for the IP
// and never hashes IPs. Raw IPs and account names are never stored: admin
// account keys are SHA-256 hashes of the normalised account name.
import { createHash } from "node:crypto";

export type HitResult = { allowed: boolean; count: number; retryAfterMs: number };

export interface RateLimitStore {
  hit(key: string, limit: number, windowMs: number, nowMs: number): Promise<HitResult>;
}

export class MemoryRateLimitStore implements RateLimitStore {
  private readonly maxKeys: number;
  private readonly entries = new Map<string, number[]>();

  constructor(opts?: { maxKeys?: number }) {
    const max = opts?.maxKeys;
    this.maxKeys = typeof max === "number" && Number.isFinite(max) && max >= 1 ? Math.floor(max) : 10_000;
  }

  async hit(key: string, limit: number, windowMs: number, nowMs: number): Promise<HitResult> {
    const cutoff = nowMs - windowMs;
    const list = (this.entries.get(key) ?? []).filter((t) => t > cutoff);
    this.entries.delete(key);

    let result: HitResult;
    if (list.length < limit) {
      list.push(nowMs);
      result = { allowed: true, count: list.length, retryAfterMs: 0 };
    } else {
      const oldest = list.length > 0 ? list[0] : nowMs;
      result = { allowed: false, count: list.length, retryAfterMs: Math.max(0, oldest + windowMs - nowMs) };
    }

    if (list.length > 0) this.entries.set(key, list);
    while (this.entries.size > this.maxKeys) {
      const first = this.entries.keys().next();
      if (first.done) break;
      this.entries.delete(first.value);
    }
    return result;
  }
}

let defaultStore: RateLimitStore = new MemoryRateLimitStore();

export function setRateLimitStore(store: RateLimitStore): void {
  defaultStore = store;
}

export function __resetRateLimits(): void {
  defaultStore = new MemoryRateLimitStore();
}

function toSeconds(ms: number): number {
  if (!Number.isFinite(ms)) return 1;
  return Math.max(1, Math.ceil(ms / 1000));
}

export async function rateLimit(
  key: string,
  opts: { limit: number; windowMs: number; store?: RateLimitStore; now?: number },
): Promise<{ ok: boolean; remaining: number; retryAfter: number }> {
  const { limit, windowMs } = opts;
  if (typeof limit !== "number" || !Number.isFinite(limit) || limit <= 0) {
    return { ok: false, remaining: 0, retryAfter: toSeconds(windowMs) };
  }
  const now = opts.now ?? Date.now();
  const store = opts.store ?? defaultStore;
  const r = await store.hit(key, limit, windowMs, now);
  if (!r.allowed) return { ok: false, remaining: 0, retryAfter: toSeconds(r.retryAfterMs) };
  return { ok: true, remaining: Math.max(0, Math.floor(limit) - r.count), retryAfter: 0 };
}

export const RATE_LIMITS = {
  waitlist: { limit: 5, windowMs: 600_000 },
  interview: { limit: 3, windowMs: 600_000 },
  events: { limit: 120, windowMs: 60_000 },
  adminLogin: { limit: 5, windowMs: 900_000 },
  adminLoginAccount: { limit: 10, windowMs: 3_600_000 },
  adminApi: { limit: 60, windowMs: 60_000 },
} as const;

export type RateLimitPreset = keyof typeof RATE_LIMITS;

export const TOO_MANY_REQUESTS = "Too many requests. Try again in a few minutes.";
export const ADMIN_LOCKOUT_MESSAGE = "Too many login attempts for this account. Try again in an hour.";

export type RateLimitKeyOptions = {
  ipKey: (req: Request) => string;
  key?: (req: Request) => string | null | undefined;
};

/**
 * Wraps a route handler with a preset rate limit. Returns 429 JSON with a
 * Retry-After header when blocked. The caller must supply ipKey; there is no
 * default IP parsing (fail closed).
 *
 * Intended route usage:
 *
 *   import { clientIpHash } from "@/src/lib/client-ip";
 *   export const POST = withRateLimit(handler, "interview", {
 *     ipKey: (req) => clientIpHash(req.headers, { trustProxy: env.TRUST_PROXY, salt }),
 *   });
 *
 * For adminApi, pass key: (req) => sessionId ?? null; it falls back to ipKey.
 */
export function withRateLimit<A extends unknown[]>(
  handler: (req: Request, ...rest: A) => Response | Promise<Response>,
  preset: RateLimitPreset,
  opts: RateLimitKeyOptions,
): (req: Request, ...rest: A) => Promise<Response> {
  if (!opts || typeof opts.ipKey !== "function") {
    throw new TypeError("withRateLimit requires opts.ipKey (a salted client IP hash function)");
  }
  const { ipKey, key } = opts;
  const cfg = RATE_LIMITS[preset];
  return async (req: Request, ...rest: A): Promise<Response> => {
    const custom = key?.(req);
    const id = custom ? custom : ipKey(req);
    const r = await rateLimit(`${preset}:${id}`, { limit: cfg.limit, windowMs: cfg.windowMs });
    if (!r.ok) {
      return Response.json(
        { error: TOO_MANY_REQUESTS },
        { status: 429, headers: { "Retry-After": String(r.retryAfter) } },
      );
    }
    return handler(req, ...rest);
  };
}

function sha256hex(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

export async function checkAdminAccount(
  account: string,
  now?: number,
): Promise<{ ok: boolean; retryAfter: number; message?: string }> {
  const cfg = RATE_LIMITS.adminLoginAccount;
  const key = `adminLoginAccount:${sha256hex(String(account).trim().toLowerCase())}`;
  const r = await rateLimit(key, { limit: cfg.limit, windowMs: cfg.windowMs, now });
  if (!r.ok) return { ok: false, retryAfter: r.retryAfter, message: ADMIN_LOCKOUT_MESSAGE };
  return { ok: true, retryAfter: 0 };
}
