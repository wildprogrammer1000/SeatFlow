import "./globals.css";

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
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
