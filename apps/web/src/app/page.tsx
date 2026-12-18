import { headers } from "next/headers";
import type { Metadata } from "next";
import CatalogApp from "./Catalog";
import { eventUrl, performanceById, performances, site } from "./seo";

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export async function generateMetadata({
  searchParams,
}: Props): Promise<Metadata> {
  const params = await searchParams;
  const id = first(params.performance);
  const step = first(params.step);
  const privateView = !!step || params.booking !== undefined;
  const filtered = !!(params.q || params.date || params.showtime);
  const event = id && !privateView ? await performanceById(id) : undefined;
  const title =
    step === "gate"
      ? "입장 관리"
      : step === "profile"
        ? "마이페이지"
        : step === "history"
          ? "예매 내역"
          : step === "tickets"
            ? "내 티켓"
            : privateView
              ? "공연 예매"
              : event
                ? event.title + " · 공연 정보 및 예매"
                : id
                  ? "공연 상세"
                  : filtered
                    ? "공연 검색"
                    : "공연 찾기 · 좌석 예매";
  const description = privateView
    ? "SeatFlow에서 예매 정보를 확인하세요."
    : event
      ? [event.genre, event.shows[0]?.venue, event.minutes + "분"]
          .filter(Boolean)
          .join(" · ") +
        ". " +
        event.description
      : "SeatFlow(시트플로우)에서 공연 일정을 찾고 실시간으로 좌석을 선택하세요. 예매 대기열과 좌석 선점부터 모의 결제, QR 티켓 발급과 입장 관리까지 체험할 수 있습니다.";
  const canonical = event ? eventUrl(event.id) : site.href;
  const index = !privateView && !filtered && (!id || !!event);
  const image = new URL("/seatflow-share.png", site).href;
  const home = !privateView && !filtered && !id;
  const socialTitle = home
    ? "SeatFlow(시트플로우) | 실시간 공연 좌석 예매 시스템"
    : title + " | SeatFlow";
  const naver = process.env.NAVER_SITE_VERIFICATION?.trim();
  return {
    title: { absolute: socialTitle },
    verification: home
      ? {
          google: process.env.GOOGLE_SITE_VERIFICATION?.trim() || undefined,
          other: naver ? { "naver-site-verification": naver } : undefined,
        }
      : undefined,
    description,
    robots: { index, follow: !privateView },
    ...(!privateView && (!id || event) ? { alternates: { canonical } } : {}),
    openGraph: {
      type: "website",
      locale: "ko_KR",
      siteName: "SeatFlow",
      title: socialTitle,
      description,
      url: canonical,
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          alt: "SeatFlow 공연 찾기와 좌석 예매",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
      images: [image],
    },
  };
}
export default async function Page({ searchParams }: Props) {
  const params = await searchParams;
  const id = first(params.performance);
  const privateView = !!params.step || params.booking !== undefined;
  const event = id && !privateView ? await performanceById(id) : undefined;
  const events =
    !id && !privateView && !params.q && !params.date
      ? await performances()
      : undefined;
  const schema = event
    ? {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "공연 찾기",
            item: site.href,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: event.title,
            item: eventUrl(event.id),
          },
        ],
      }
    : !id && !privateView && !params.q && !params.date && !params.showtime
      ? {
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: "SeatFlow",
          alternateName: "시트플로우",
          url: site.href,
          inLanguage: "ko-KR",
        }
      : null;
  return (
    <>
      {schema && (
        <script
          nonce={(await headers()).get("x-nonce") ?? undefined}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(schema).replace(/</g, "\\u003c"),
          }}
        />
      )}
      <CatalogApp event={event} events={events} />
    </>
  );
}
