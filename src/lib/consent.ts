export const CONSENT_COOKIE = "synell_consent";
export const CONSENT_MAX_AGE = 15552000;

export type ConsentValue = "granted" | "denied";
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
