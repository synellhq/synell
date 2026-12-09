const NONCE_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export function buildSecurityHeaders({
  nonce,
  isProd,
}: {
  nonce: string;
  isProd: boolean;
}): Record<string, string> {
  if (typeof nonce !== "string" || !NONCE_RE.test(nonce)) {
    throw new Error("Invalid CSP nonce");
  }

  const scriptSrc = isProd
    ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`
    : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval'`;

  const csp = [
    "default-src 'self'",
    scriptSrc,
    // 'unsafe-inline' is kept because next/font and React style attributes need it.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "upgrade-insecure-requests",
  ].join("; ");

  const headers: Record<string, string> = {
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), interest-cohort=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Frame-Options": "DENY",
  };
  if (isProd) {
    headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains; preload";
  }
  return headers;
}

export function generateNonce(): string {
  return btoa(crypto.randomUUID());
}

export function httpsRedirectUrl({
  proto,
  host,
  pathname,
  search,
  isProd,
}: {
  proto: string | null | undefined;
  host: string | null | undefined;
  pathname: string;
  search: string;
  isProd: boolean;
}): string | null {
  if (!isProd) return null;
  const first = (proto ?? "").split(",")[0].trim().toLowerCase();
  if (first !== "http" || !host) return null;
  return `https://${host}${pathname}${search}`;
}
