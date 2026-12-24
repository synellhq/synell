export const CONSENT_COOKIE = "synell_consent";
export const CONSENT_MAX_AGE = 15552000;

export type CookieInfo = {
  readonly name: string;
  readonly purpose: string;
  readonly durationSeconds: number;
  readonly category: string;
};

// Every cookie the site sets. The /cookies table is generated from this list.
export const COOKIE_INVENTORY: readonly CookieInfo[] = [
  {
    name: CONSENT_COOKIE,
    purpose: "Stores your cookie choice",
    durationSeconds: CONSENT_MAX_AGE,
    category: "Strictly necessary",
  },
  {
    name: "__Host-synell_admin",
    purpose: "Keeps the site owner signed in to the admin area (admin only)",
    // Must equal SESSION_TTL_SECONDS in src/lib/auth.ts (pinned by a unit test).
    durationSeconds: 28800,
    category: "Strictly necessary",
  },
];

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

export function formatDuration(seconds: number): string {
  if (seconds % 86400 === 0) return plural(seconds / 86400, "day");
  if (seconds % 3600 === 0) return plural(seconds / 3600, "hour");
  return plural(Math.round(seconds / 60), "minute");
}

export type ConsentValue ="granted" | "denied";
export type ConsentState = ConsentValue | "unset";

export function parseConsentCookie(cookieHeader: string | null | undefined): ConsentValue | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() !== CONSENT_COOKIE) continue;
    const v = part.slice(idx + 1).trim();
    return v === "granted" || v === "denied" ? v : null;
  }
  return null;
}

export function hasPrivacySignal(headers: Headers): boolean {
  return headers.get("sec-gpc")?.trim() === "1" || headers.get("dnt")?.trim() === "1";
}

export function resolveConsent(headers: Headers): ConsentState {
  if (hasPrivacySignal(headers)) return "denied";
  return parseConsentCookie(headers.get("cookie")) ?? "unset";
}

export type ConsentChoiceResult =
  | { ok: true; data: { consent: ConsentValue } }
  | { ok: false; fieldErrors: Record<string, string> };

export function parseConsentChoice(input: unknown): ConsentChoiceResult {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, fieldErrors: { consent: "Choose granted or denied" } };
  }
  const obj = input as Record<string, unknown>;
  const extra = Object.keys(obj).find((k) => k !== "consent");
  if (extra !== undefined) {
    return { ok: false, fieldErrors: { [extra]: "Unexpected field" } };
  }
  const v = obj.consent;
  if (v !== "granted" && v !== "denied") {
    return { ok: false, fieldErrors: { consent: "Choose granted or denied" } };
  }
  return { ok: true, data: { consent: v } };
}

export function buildConsentCookie(value: ConsentValue, opts: { secure: boolean }): string {
  const base = `${CONSENT_COOKIE}=${value}; Path=/; Max-Age=${CONSENT_MAX_AGE}; HttpOnly; SameSite=Lax`;
  return opts.secure ? `${base}; Secure` : base;
}
