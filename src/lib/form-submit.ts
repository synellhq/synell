export type SubmitFailure = { fieldErrors: Record<string, string>; formError: string };

const NETWORK = "Couldn't reach the server. Check your connection and try again.";
const INVALID = "Check your details and try again.";
const RATE = "Too many requests. Try again in a few minutes.";
const GENERIC = "Something went wrong. Please try again.";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function mapSubmitError(err: { status: number; data: unknown } | null): SubmitFailure {
  if (!err) return { fieldErrors: {}, formError: NETWORK };
  if (err.status === 400) {
    const fieldErrors: Record<string, string> = {};
    const raw = isRecord(err.data) ? err.data.fieldErrors : null;
    if (isRecord(raw)) {
      for (const [k, v] of Object.entries(raw)) {
        if (typeof v === "string") fieldErrors[k] = v;
      }
    }
    return { fieldErrors, formError: Object.keys(fieldErrors).length > 0 ? "" : INVALID };
  }
  if (err.status === 429) {
    const msg = isRecord(err.data) ? err.data.error : null;
    const ok = typeof msg === "string" && msg.trim().length > 0 && !/\n/.test(msg);
    return { fieldErrors: {}, formError: ok ? (msg as string) : RATE };
  }
  return { fieldErrors: {}, formError: GENERIC };
}

export function firstInvalid(
  order: readonly string[],
  errors: Record<string, string | undefined>,
): string | null {
  for (const k of order) {
    const v = errors[k];
    if (typeof v === "string" && v.length > 0) return k;
  }
  return null;
}
