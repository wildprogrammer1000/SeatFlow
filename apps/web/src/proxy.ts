import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const deployed = process.env.STANDALONE === "1";
  const socket = deployed
    ? "wss://seatflow.seungjuh.com"
    : "ws://localhost:* ws://127.0.0.1:*";
  const analytics =
    !dev && request.headers.get("host") === "seatflow.seungjuh.com"
      ? " https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com"
      : "";
  const policy = [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src 'self' 'nonce-${nonce}'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://storage.seungjuh.com${analytics}`,
    `connect-src 'self' ${socket}${analytics}`,
  ].join("; ");
  // Next reads the request policy to nonce its bootstrap and streaming scripts.
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  headers.set("x-nonce", nonce);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: [
    "/",
    "/admin/:path*",
    "/journey/:path*",
    "/demo/:path*",
    "/docs",
    "/about",
  ],
};
