import type { SessionClaims } from "./auth";

/** Edge-safe admin session checks (Web Crypto only). Mirrors verifySession in ./auth. */

const SESSION_TTL_SECONDS = 28800;
const MAX_FUTURE_SKEW_SECONDS = 60;
const B64URL_RE = /^[A-Za-z0-9_-]+$/;

export function adminCookieName(nodeEnv: string): string {
  return nodeEnv === "production" ? "__Host-synell_admin" : "synell_admin";
}

function decodeB64url(value: string): Uint8Array<ArrayBuffer> | null {
  if (!B64URL_RE.test(value) || value.length % 4 === 1) return null;
  const b64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  if (bin.length === 0) return null;
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function encodeB64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Returns the claims of a valid, unexpired session token, or null. Never throws. */
export async function verifySessionEdge(
  token: unknown,
  secret: string,
  now: number = Date.now(),
): Promise<SessionClaims | null> {
  try {
    if (typeof secret !== "string" || secret.length === 0) return null;
    if (typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [p, s] = parts;
    if (!p || !s) return null;

    const sig = decodeB64url(s);
    // Reject non-canonical encodings (stray trailing bits) so a flipped last char never verifies.
    if (!sig || encodeB64url(sig) !== s) return null;
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify("HMAC", key, sig, enc.encode(p));
    if (!ok) return null;

    const payload = decodeB64url(p);
    if (!payload) return null;
    const data: unknown = JSON.parse(new TextDecoder().decode(payload));
    if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
    if (Object.getPrototypeOf(data) !== Object.prototype) return null;
    const { iat, exp, role, id } = data as Record<string, unknown>;
    if (typeof iat !== "number" || !Number.isFinite(iat)) return null;
    if (typeof exp !== "number" || !Number.isFinite(exp)) return null;
    if (role !== "admin") return null;
    if (typeof id !== "string" || id.length === 0) return null;

    const lifetime = exp - iat;
    if (lifetime <= 0 || lifetime > SESSION_TTL_SECONDS) return null;
    const nowSec = Math.floor(now / 1000);
    if (iat > nowSec + MAX_FUTURE_SKEW_SECONDS) return null;
    if (nowSec >= exp) return null;

    return { iat, exp, role, id };
  } catch {
    return null;
  }
}
