import type { NextConfig } from "next";
export default {
  ...(process.env.STANDALONE === "1" ? { output: "standalone" as const } : {}),
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(), geolocation=()",
          },
          ...(process.env.STANDALONE === "1"
            ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]
            : [
                { key: "X-Content-Type-Options", value: "nosniff" },
                { key: "Referrer-Policy", value: "same-origin" },
              ]),
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination:
          (process.env.API_ORIGIN || "http://127.0.0.1:4200") + "/:path*",
      },
    ];
  },
} satisfies NextConfig;
