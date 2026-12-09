import { NextResponse, type NextRequest } from "next/server";
import { env } from "./src/lib/env";
import {
  buildSecurityHeaders,
  generateNonce,
  httpsRedirectUrl,
} from "./src/lib/security-headers";

const isProd = env.NODE_ENV === "production";

const POST_ONLY_API = ["/api/waitlist", "/api/interview", "/api/consent"];

export function middleware(request: NextRequest) {
  if (POST_ONLY_API.includes(request.nextUrl.pathname) && request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: {
        Allow: "POST",
        "Content-Type": "application/json",
        ...buildSecurityHeaders({ nonce: generateNonce(), isProd }),
      },
    });
  }

  const url = httpsRedirectUrl({
    proto: request.headers.get("x-forwarded-proto"),
    host: request.headers.get("host"),
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    isProd,
  });
  if (url) {
    return NextResponse.redirect(url, 308);
  }

  const nonce = generateNonce();
  const securityHeaders = buildSecurityHeaders({ nonce, isProd });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", securityHeaders["Content-Security-Policy"]);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  for (const [key, value] of Object.entries(securityHeaders)) {
    response.headers.set(key, value);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
