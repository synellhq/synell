import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const SESSION_TTL_SECONDS = 28800;

/** Clock skew allowed for a token's iat, in seconds. */
const MAX_FUTURE_SKEW_SECONDS = 60;
const KEY_BYTES = 64;
const B64URL_RE = /^[A-Za-z0-9_-]+$/;

export type SessionClaims = { iat: number; exp: number; role: "admin"; id: string };

export type AdminCookie = {
  name: string;
  options: {
    httpOnly: true;
    secure: boolean;
    sameSite: "strict";
    path: "/";
    maxAge: number;
  };
};

export type AdminConfig = { secret?: string; passwordHash?: string; nodeEnv: string };

function reject(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

function decodeB64url(value: string): Buffer | null {
  if (!B64URL_RE.test(value)) return null;
  const buf = Buffer.from(value, "base64url");
  return buf.length > 0 ? buf : null;
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Checks a password against a `scrypt$<salt>$<key>` hash (base64url, see scripts/hash-password.mjs). */
export function verifyPassword(password: unknown, stored: unknown): boolean {
  try {
    if (typeof password !== "string" || typeof stored !== "string") return false;
    const parts = stored.split("$");
    if (parts.length !== 3 || parts[0] !== "scrypt") return false;
    const salt = decodeB64url(parts[1]);
    const key = decodeB64url(parts[2]);
    if (!salt || !key || key.length !== KEY_BYTES) return false;
    const actual = scryptSync(password, salt, KEY_BYTES);
    return safeEqual(actual, key);
  } catch {
    return false;
  }
}

function hmac(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

/** Signs an 8h admin session token: `<base64url(json)>.<base64url(hmac-sha256)>`. */
export function signSession(secret: string, now: number = Date.now()): string {
  if (typeof secret !== "string" || secret.length === 0) {
    throw new TypeError("signSession: secret must be a non-empty string");
  }
  const iat = Math.floor(now / 1000);
  const claims: SessionClaims = {
    iat,
    exp: iat + SESSION_TTL_SECONDS,
    role: "admin",
    id: randomBytes(16).toString("base64url"),
  };
  const p = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${p}.${hmac(secret, p)}`;
}

/** Returns the claims of a valid, unexpired session token, or null. Never throws. */
export function verifySession(
  token: unknown,
  secret: string,
  now: number = Date.now(),
): SessionClaims | null {
  try {
    if (typeof secret !== "string" || secret.length === 0) return null;
    if (typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [p, s] = parts;
    if (!p || !s) return null;

    const given = decodeB64url(s);
    if (!given) return null;
    const expected = Buffer.from(hmac(secret, p), "base64url");
    if (!safeEqual(given, expected)) return null;

    if (!B64URL_RE.test(p)) return null;
    const data: unknown = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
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

/** Admin session cookie: `__Host-` + Secure in production, plain name elsewhere. Never sets Domain. */
export function adminCookie(nodeEnv: string): AdminCookie {
  const prod = nodeEnv === "production";
  return {
    name: prod ? "__Host-synell_admin" : "synell_admin",
    options: {
      httpOnly: true,
      secure: prod,
      sameSite: "strict",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    },
  };
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

/** 404 when admin isn't configured, 401 on a missing/invalid session, claims otherwise. */
export async function requireAdminWith(
  req: Request,
  cfg: AdminConfig,
  now?: number,
): Promise<SessionClaims | Response> {
  const { secret, passwordHash } = cfg;
  if (typeof secret !== "string" || secret.length === 0) return reject(404, "Not found");
  if (typeof passwordHash !== "string" || passwordHash.length === 0) return reject(404, "Not found");

  const token = readCookie(req.headers.get("cookie"), adminCookie(cfg.nodeEnv).name);
  if (!token) return reject(401, "Unauthorized");
  const claims = verifySession(token, secret, now ?? Date.now());
  return claims ?? reject(401, "Unauthorized");
}

export async function isAdminConfigured(): Promise<boolean> {
  const { features } = await import("./env");
  return features.admin;
}

export async function requireAdmin(req: Request, now?: number): Promise<SessionClaims | Response> {
  const { env, features } = await import("./env");
  if (!features.admin) return reject(404, "Not found");
  return requireAdminWith(
    req,
    {
      secret: env.ADMIN_SESSION_SECRET,
      passwordHash: env.ADMIN_PASSWORD_HASH,
      nodeEnv: env.NODE_ENV,
    },
    now,
  );
}
