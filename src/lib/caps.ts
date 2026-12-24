// Daily spend caps per kind and a per-address confirmation email limit.
//
// State lives in a CapsStore. The default MemoryCapsStore is per instance: it
// resets on restart/redeploy and is not shared across instances. The
// PostgresCapsStore (atomic upsert on daily_caps plus rate_limit_hit) holds
// across instances. Swap it in with setCapsStore. Callers pass the caps in
// (this module does not read env). When a function resolves false, the caller
// skips the action (send, insert, track) and still gives the visitor its
// normal response. Any store error resolves false (fail closed).
//
// No relative value imports here: tests load this file directly without an
// extension resolve hook, and nothing may run at import time during build.
import { createHash } from "node:crypto";
import type { SqlClient } from "./store/postgres";

export type CapKind = "email" | "signup" | "event";

export interface CapsStore {
  consume(kind: CapKind, cap: number, day: string): Promise<boolean>;
  allowConfirmation(hash: string, nowMs: number): Promise<boolean>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export class MemoryCapsStore implements CapsStore {
  private readonly daily = new Map<CapKind, { day: string; count: number }>();
  private readonly confirmations = new Map<string, number>();

  async consume(kind: CapKind, cap: number, day: string): Promise<boolean> {
    let state = this.daily.get(kind);
    if (!state || state.day !== day) {
      state = { day, count: 0 };
      this.daily.set(kind, state);
    }
    if (state.count < cap) {
      state.count += 1;
      return true;
    }
    return false;
  }

  async allowConfirmation(hash: string, nowMs: number): Promise<boolean> {
    for (const [k, last] of this.confirmations) {
      if (nowMs - last >= DAY_MS) this.confirmations.delete(k);
    }
    const last = this.confirmations.get(hash);
    if (last !== undefined && nowMs - last < DAY_MS) return false;
    this.confirmations.set(hash, nowMs);
    return true;
  }
}

// Every parameter is cast explicitly: postgres.js sends numbers as text.
export class PostgresCapsStore implements CapsStore {
  private readonly sql: SqlClient;

  constructor(sql: SqlClient) {
    if (typeof sql !== "function") throw new TypeError("PostgresCapsStore requires a sql tag function");
    this.sql = sql;
  }

  // One atomic statement: a returned row means allowed, no row means the cap
  // was reached (the conditional update leaves the count unchanged).
  async consume(kind: CapKind, cap: number, day: string): Promise<boolean> {
    const sql = this.sql;
    const rows = await sql`insert into public.daily_caps (kind, day, count) values (${kind}::text, ${day}::date, 1) on conflict (kind, day) do update set count = public.daily_caps.count + 1 where public.daily_caps.count < ${cap}::integer returning count`;
    return Array.isArray(rows) && rows.length > 0;
  }

  async allowConfirmation(hash: string, nowMs: number): Promise<boolean> {
    const sql = this.sql;
    const rows = await sql`select * from public.rate_limit_hit(${"confirm:" + hash}::text, ${1}::integer, ${DAY_MS}::bigint, ${nowMs}::bigint)`;
    const row: unknown = Array.isArray(rows) ? rows[0] : undefined;
    const allowed =
      row !== null && typeof row === "object" ? (row as Record<string, unknown>).allowed : undefined;
    if (typeof allowed !== "boolean") throw new Error("rate_limit_hit: invalid allowed");
    return allowed === true;
  }
}

export function selectCapsStore(opts: { features: { postgres?: boolean }; sql?: SqlClient }): CapsStore {
  if (opts.features.postgres) {
    if (!opts.sql) throw new TypeError("selectCapsStore: postgres enabled but no sql given");
    return new PostgresCapsStore(opts.sql);
  }
  return new MemoryCapsStore();
}

let capsStore: CapsStore = new MemoryCapsStore();
// Last UTC day cap_reached was logged per kind, for this process.
const loggedDay = new Map<CapKind, string>();

export function setCapsStore(s: CapsStore): void {
  capsStore = s;
}

function normaliseCap(cap: number): number {
  if (typeof cap !== "number" || !Number.isFinite(cap) || cap < 0) return 0;
  return Math.floor(cap);
}

function logCapReached(kind: CapKind, day: string): void {
  if (loggedDay.get(kind) === day) return;
  loggedDay.set(kind, day);
  console.warn(`cap_reached kind=${kind} day=${day}`);
}

export async function consumeDaily(
  kind: CapKind,
  cap: number,
  now: Date = new Date(),
  store: CapsStore = capsStore,
): Promise<boolean> {
  try {
    const day = now.toISOString().slice(0, 10);
    const n = normaliseCap(cap);
    // Cap 0 skips the store: the upsert would otherwise insert a first row.
    const allowed = n > 0 ? await store.consume(kind, n, day) : false;
    if (!allowed) logCapReached(kind, day);
    return allowed;
  } catch {
    return false;
  }
}

export async function allowConfirmationEmail(
  address: string,
  now: Date = new Date(),
  store: CapsStore = capsStore,
): Promise<boolean> {
  try {
    const hash = createHash("sha256").update(String(address).trim().toLowerCase()).digest("hex");
    return await store.allowConfirmation(hash, now.getTime());
  } catch {
    return false;
  }
}

export function __resetCaps(): void {
  capsStore = new MemoryCapsStore();
  loggedDay.clear();
}
