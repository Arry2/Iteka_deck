import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/cookie-names";
const isDev = process.env.NODE_ENV !== "production";

/**
 * Content-Security-Policy with a fresh nonce per request. Next.js reads the
 * nonce from the request's CSP header and adds it to its own <script> tags,
 * so only scripts we serve can run — injected inline scripts are blocked.
 */
function contentSecurityPolicy(nonce: string) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Charts and Next.js set inline style attributes; styles can't run code.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    // The offline service worker (/sw.js) and the install manifest.
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function hasBody(request: NextRequest) {
  const length = request.headers.get("content-length");
  return (length !== null && length !== "0") || request.headers.has("transfer-encoding");
}

function isJson(request: NextRequest) {
  const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  return type === "application/json";
}

/**
 * Cross-site request forgery guard for the API. Browsers always send `Origin`
 * on POST/PUT/PATCH/DELETE; if it names another site the request is refused,
 * so a malicious page can't use a signed-in visitor's cookie to act for them.
 * (Requests without Origin come from scripts, which have no cookie to abuse.)
 */
function crossSiteWrite(request: NextRequest) {
  if (SAFE_METHODS.has(request.method)) return false;
  if (request.headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return true; // "null" or garbage
  }
  const allowed = new Set<string>();
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (host) allowed.add(host.split(",")[0].trim());
  allowed.add(request.nextUrl.host);
  for (const configured of [process.env.APP_BASE_URL, process.env.APP_URL]) {
    try {
      if (configured) allowed.add(new URL(configured).host);
    } catch {
      /* ignore bad config */
    }
  }
  return !allowed.has(originHost);
}

/**
 * 0. Blocks cross-site writes to /api.
 * 1. Sends signed-out visitors from /dashboard to /login (the dashboard
 *    layout still validates the session against the database).
 * 2. Adds the nonce-based Content-Security-Policy to every page.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
    if (crossSiteWrite(request)) {
      return NextResponse.json(
        { error: "Cross-site request blocked.", code: "csrf" },
        { status: 403 },
      );
    }
    // Every API write is JSON. Refusing other bodies blocks HTML-form CSRF
    // (forms can't send application/json) even in browsers without Origin.
    if (!SAFE_METHODS.has(request.method) && hasBody(request) && !isJson(request)) {
      return NextResponse.json({ error: "Send JSON.", code: "unsupported_media_type" }, { status: 415 });
    }
    // Strip any client-supplied internal header so nothing downstream trusts it.
    const requestHeaders = new Headers(request.headers);
    requestHeaders.delete("x-pathname");
    requestHeaders.delete("x-nonce");
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    // API answers are per-user: never stored by browsers or shared caches.
    if (!pathname.startsWith("/api/media/")) response.headers.set("Cache-Control", "no-store, max-age=0");
    return response;
  }

  if (pathname.startsWith("/dashboard") && !request.cookies.get(SESSION_COOKIE)?.value) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  // Lets server layouts know the path (used by the REQUIRE_2FA gate). Always
  // overwritten here, so a client can't supply its own.
  requestHeaders.set("x-pathname", pathname);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    "/api/:path*",
    // Pages — not static files.
    "/((?!_next/static|_next/image|icon.svg|favicon.ico|sw.js|manifest.webmanifest|icons/).*)",
  ],
};
