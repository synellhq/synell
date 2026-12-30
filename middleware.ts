import { NextResponse, type NextRequest } from "next/server";
import { env, features } from "./src/lib/env";
import { adminCookieName, verifySessionEdge } from "./src/lib/auth-edge";
import {
  buildSecurityHeaders,
  generateNonce,
  httpsRedirectUrl,
} from "./src/lib/security-headers";

const isProd = env.NODE_ENV === "production";

const POST_ONLY_API = ["/api/waitlist", "/api/interview", "/api/consent"];

const ADMIN_API_OPEN = ["/api/admin/login", "/api/admin/logout"];

function isUnder(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(base + "/");
}

async function isAuthed(request: NextRequest): Promise<boolean> {
  const secret = env.ADMIN_SESSION_SECRET;
  if (!features.admin || !secret) return false;
  const token = request.cookies.get(adminCookieName(env.NODE_ENV))?.value;
  return (await verifySessionEdge(token, secret)) !== null;
}

export async function middleware(request: NextRequest) {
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

  const { pathname } = request.nextUrl;

  if (isUnder(pathname, "/api/admin") && !ADMIN_API_OPEN.includes(pathname)) {
    if (!(await isAuthed(request))) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          ...securityHeaders,
        },
      });
    }
  }

  const isAdminPage = isUnder(pathname, "/admin");
  if (isAdminPage && pathname !== "/admin/login" && !(await isAuthed(request))) {
    const redirect = NextResponse.redirect(new URL("/admin/login", request.url));
    for (const [key, value] of Object.entries(securityHeaders)) {
      redirect.headers.set(key, value);
    }
    redirect.headers.set("Cache-Control", "no-store");
    return redirect;
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", securityHeaders["Content-Security-Policy"]);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  for (const [key, value] of Object.entries(securityHeaders)) {
    response.headers.set(key, value);
  }
  if (isAdminPage) {
    response.headers.set("Cache-Control", "no-store");
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
