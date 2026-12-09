// Client IP hashing. Only a salted SHA-256 hash ever leaves this module: the raw IP is
// never returned, logged or stored. Does not read env; callers pass trustProxy and salt.
import { createHash } from "node:crypto";

export type ClientIpOptions = { trustProxy: boolean; salt: string };

export function hashIp(ip: string, salt: string): string {
  return createHash("sha256").update(salt).update("\u0000").update(ip).digest("hex");
}

function pickIp(headers: Headers, trustProxy: boolean): string {
  if (trustProxy) {
    const first = (headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
    if (first) return first;
  }
  const real = (headers.get("x-real-ip") ?? "").trim();
  if (real) return real;
  return "unknown";
}

export function clientIpHash(headers: Headers, opts: ClientIpOptions): string {
  return hashIp(pickIp(headers, opts.trustProxy), opts.salt);
}
