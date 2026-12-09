// Daily spend caps per kind and a per-address confirmation email limit.
//
// State is in-memory only: it resets on restart/redeploy and is not shared
// across instances. Callers pass the caps in (this module does not read env).
// When a function returns false, the caller skips the action (send, insert,
// track) and still gives the visitor its normal response.
import { createHash } from "node:crypto";

export type CapKind = "email" | "signup" | "event";

type DailyState = { day: string; count: number; logged: boolean };

const DAY_MS = 24 * 60 * 60 * 1000;

const daily = new Map<CapKind, DailyState>();
const confirmations = new Map<string, number>();

function normaliseCap(cap: number): number {
  if (typeof cap !== "number" || !Number.isFinite(cap) || cap < 0) return 0;
  return Math.floor(cap);
}

export function consumeDaily(kind: CapKind, cap: number, now: Date = new Date()): boolean {
  try {
    const day = now.toISOString().slice(0, 10);
    let state = daily.get(kind);
    if (!state || state.day !== day) {
      state = { day, count: 0, logged: false };
      daily.set(kind, state);
    }
    if (state.count < normaliseCap(cap)) {
      state.count += 1;
      return true;
    }
    if (!state.logged) {
      state.logged = true;
      console.warn(`cap_reached kind=${kind} day=${day}`);
    }
    return false;
  } catch {
    return false;
  }
}

export function allowConfirmationEmail(address: string, now: Date = new Date()): boolean {
  try {
    const t = now.getTime();
    for (const [k, last] of confirmations) {
      if (t - last >= DAY_MS) confirmations.delete(k);
    }
    const key = createHash("sha256").update(String(address).trim().toLowerCase()).digest("hex");
    const last = confirmations.get(key);
    if (last !== undefined && t - last < DAY_MS) return false;
    confirmations.set(key, t);
    return true;
  } catch {
    return false;
  }
}

export function __resetCaps(): void {
  daily.clear();
  confirmations.clear();
}
