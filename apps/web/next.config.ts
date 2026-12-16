import type { NextConfig } from "next";
export default {
  ...(process.env.STANDALONE === "1" ? { output: "standalone" as const } : {}),
  devIndicators: false,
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
