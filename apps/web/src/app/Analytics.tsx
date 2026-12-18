"use client";

import { usePathname, useSearchParams } from "next/navigation";
import Script from "next/script";
import { useEffect, useRef } from "react";

const measurementId = "G-MQKDY6ZQ5N";
const origin = "https://seatflow.seungjuh.com";

declare global {
  interface Window {
    dataLayer?: IArguments[];
  }
}

function gtag(..._args: unknown[]) {
  // The Google tag reads command entries as Arguments objects.
  (window.dataLayer ??= []).push(arguments);
}

// Never forward raw query strings, titles, identifiers or referrer paths.
function screen(
  path: string,
  params: URLSearchParams,
): [string, string] | null {
  if (path === "/docs") {
    switch (params.get("section")) {
      case "adr":
        return ["/docs?section=adr", "설계 결정"];
      case "api":
        return ["/docs?section=api", "API 설계서"];
      case "data":
        return ["/docs?section=data", "데이터 모델"];
      default:
        return ["/docs", "다이어그램"];
    }
  }
  if (path === "/about") return [path, "SeatFlow 소개"];
  if (path === "/journey") return [path, "예매 시나리오"];
  if (path === "/demo") return [path, "좌석 체험"];
  if (path === "/admin") return [path, "공연 관리"];
  if (path !== "/") return null;
  switch (params.get("step")) {
    case "seats":
      return ["/?step=seats", "좌석 예매"];
    case "history":
      return ["/?step=history", "예매 내역"];
    case "tickets":
      return ["/?step=tickets", "내 티켓"];
    case "profile":
      return ["/?step=profile", "마이페이지"];
    case "gate":
      return ["/?step=gate", "입장 관리"];
  }
  if (params.has("performance")) return ["/performance", "공연 상세"];
  if (params.has("q") || params.has("date")) return ["/search", "공연 검색"];
  return ["/", "공연 찾기"];
}

export default function Analytics({ nonce }: { nonce: string }) {
  const path = usePathname();
  const params = useSearchParams();
  const previous = useRef<string | null>(null);
  useEffect(() => {
    if (window.location.origin !== origin) return;
    const view = screen(path, params);
    if (!view || previous.current === view[0]) return;
    const [route, title] = view;
    const referrer = previous.current
      ? origin + previous.current
      : document.referrer
        ? new URL(document.referrer).origin
        : "";
    // Apply privacy and page-view defaults before the tag initializes.
    if (!previous.current) {
      gtag("set", {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        cookie_domain: "seatflow.seungjuh.com",
      });
    }
    gtag("set", {
      page_location: origin + route,
      page_title: title,
      page_referrer: referrer,
    });
    if (!previous.current) {
      gtag("js", new Date());
      gtag("config", measurementId, { send_page_view: false });
    }
    gtag("event", "page_view", { send_to: measurementId });
    previous.current = route;
  }, [path, params]);
  return (
    <Script
      nonce={nonce}
      src={"https://www.googletagmanager.com/gtag/js?id=" + measurementId}
      strategy="afterInteractive"
      referrerPolicy="no-referrer"
    />
  );
}
