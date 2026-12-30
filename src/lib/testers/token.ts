import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const HASH_RE = /^[0-9a-f]{64}$/;

/** A fresh opaque tester token: 24 random bytes (192 bits) as base64url. */
export function generateToken(): string {
  return randomBytes(24).toString("base64url");
}

/** sha256 hex digest of a token; only this is ever stored. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Constant-time check that `token` hashes to `hash`. Compares two fixed-length
 * sha256 digests with timingSafeEqual. Never throws.
 */
export function verifyHash(token: unknown, hash: string): boolean {
  try {
    if (typeof token !== "string" || typeof hash !== "string" || !HASH_RE.test(hash)) return false;
    const a = createHash("sha256").update(token).digest();
    const b = Buffer.from(hash, "hex");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
