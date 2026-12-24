// Rate limiting over an async RateLimitStore.
//
// The default store is an in-memory sliding window: state is per instance,
// resets on restart/redeploy and is not shared across instances. Swap it with
// setRateLimitStore for a shared backend: SupabaseRateLimitStore (RPC) or
// PostgresRateLimitStore (direct SQL), both calling the fixed-window
// `rate_limit_hit` function. selectRateLimitStore picks postgres first, then
// supabase, then memory.
// Per-IP keys are salted hashes supplied by the caller (clientIpHash from
// src/lib/client-ip.ts); this module never reads request headers for the IP
// and never hashes IPs. Raw IPs and account names are never stored: admin
// account keys are SHA-256 hashes of the normalised account name.
import { createHash } from "node:crypto";
import type { SqlClient } from "./store/postgres";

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

export type SupabaseRpcClient = {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

function toNonNegative(row: Record<string, unknown>, field: string): number {
  if (!(field in row)) throw new Error(`rate_limit_hit: missing ${field}`);
  const v = row[field];
  if (typeof v !== "number" && typeof v !== "bigint" && typeof v !== "string") {
    throw new Error(`rate_limit_hit: invalid ${field}`);
  }
  if (typeof v === "string" && v.trim() === "") throw new Error(`rate_limit_hit: invalid ${field}`);
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`rate_limit_hit: invalid ${field}`);
  return n;
}

// Parses one rate_limit_hit row. Throws on anything malformed (fail closed).
function parseHitRow(row: unknown): HitResult {
  if (row === null || row === undefined || typeof row !== "object" || Array.isArray(row)) {
    throw new Error("rate_limit_hit: invalid row");
  }
  const r = row as Record<string, unknown>;
  if (typeof r.allowed !== "boolean") throw new Error("rate_limit_hit: invalid allowed");
  const count = toNonNegative(r, "count");
  const retryAfterMs = toNonNegative(r, "retry_after_ms");
  return r.allowed ? { allowed: true, count, retryAfterMs: 0 } : { allowed: false, count, retryAfterMs };
}

// Shared store backed by the Postgres RPC `rate_limit_hit`. Fails closed: any
// RPC error, rejection or malformed row throws; it never returns allowed:true
// on failure.
export class SupabaseRateLimitStore implements RateLimitStore {
  private readonly client: SupabaseRpcClient;

  constructor(client: SupabaseRpcClient) {
    if (typeof client?.rpc !== "function") {
      throw new TypeError("SupabaseRateLimitStore requires a client with an rpc function");
    }
    this.client = client;
  }

  async hit(key: string, limit: number, windowMs: number, nowMs: number): Promise<HitResult> {
    const { data, error } = await this.client.rpc("rate_limit_hit", {
      p_key: key,
      p_limit: limit,
      p_window_ms: windowMs,
      p_now_ms: nowMs,
    });
    if (error) throw new Error("rate_limit_hit failed");
    if (data === null || data === undefined) throw new Error("rate_limit_hit: no data");
    const row: unknown = Array.isArray(data) ? data[0] : data;
    return parseHitRow(row);
  }
}

// Shared store calling `rate_limit_hit` over a postgres.js tag. Every
// parameter is cast explicitly; bigint columns may come back as strings.
// Fails closed: DB errors propagate and malformed rows throw.
export class PostgresRateLimitStore implements RateLimitStore {
  private readonly sql: SqlClient;

  constructor(sql: SqlClient) {
    if (typeof sql !== "function") {
      throw new TypeError("PostgresRateLimitStore requires a sql tag function");
    }
    this.sql = sql;
  }

  async hit(key: string, limit: number, windowMs: number, nowMs: number): Promise<HitResult> {
    const sql = this.sql;
    const rows = await sql`select * from public.rate_limit_hit(${key}::text, ${limit}::integer, ${windowMs}::bigint, ${nowMs}::bigint)`;
    return parseHitRow(Array.isArray(rows) ? rows[0] : undefined);
  }
}

// Pure selector; callers pass the result to setRateLimitStore. Postgres wins
// over supabase; a missing sql/client throws instead of falling back to memory.
export function selectRateLimitStore(opts: {
  features: { supabase: boolean; postgres?: boolean };
  client?: SupabaseRpcClient;
  sql?: SqlClient;
}): RateLimitStore {
  if (opts.features.postgres) {
    if (!opts.sql) throw new TypeError("selectRateLimitStore: postgres enabled but no sql given");
    return new PostgresRateLimitStore(opts.sql);
  }
  if (opts.features.supabase) {
    if (!opts.client) throw new TypeError("selectRateLimitStore: supabase enabled but no client given");
    return new SupabaseRateLimitStore(opts.client);
  }
  return new MemoryRateLimitStore();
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
