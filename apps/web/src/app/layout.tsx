import "./globals.css";
import { headers } from "next/headers";
import Analytics from "./Analytics";

// A cached page would reuse a previous request’s CSP nonce.
export const dynamic = "force-dynamic";
import type { Metadata } from "next";
import { site } from "./seo";
export const metadata: Metadata = {
  metadataBase: site,
  title: { default: "SeatFlow | 공연 예매", template: "%s | SeatFlow" },
  applicationName: "SeatFlow",
  robots: { index: false, follow: false },
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const request = await headers();
  const nonce = request.get("x-nonce");
  const analytics =
    process.env.NODE_ENV === "production" &&
    site.origin === "https://seatflow.seungjuh.com" &&
    request.get("host") === site.host;
  return (
    <html lang="ko">
      <body>
        {children}
        {analytics && nonce && <Analytics nonce={nonce} />}
      </body>
    </html>
  );
}
