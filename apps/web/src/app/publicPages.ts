import type { Metadata } from "next";
import { site } from "./seo";

export const publicPages = {
  about: {
    path: "/about",
    title: "SeatFlow(시트플로우) 소개 · 공연 예매 체험",
    description:
      "관객, 기획자, 현장 직원이 하나의 공연을 어떻게 예매하고 운영하는지 살펴보세요. 실제 결제 없이 좌석 선점과 QR 티켓 발급을 체험할 수 있습니다.",
  },
  diagram: {
    path: "/docs",
    title: "실시간 좌석 예매 시스템 구성도와 예매 흐름",
    description:
      "Next.js와 NestJS, PostgreSQL, Redis로 구성한 SeatFlow의 시스템 구조와 좌석 선점부터 QR 검표까지의 상태 전이를 설명합니다.",
  },
  adr: {
    path: "/docs?section=adr",
    title: "티켓팅 동시성 제어와 Redis 대기열 설계 · ADR",
    description:
      "SeatFlow가 회차별 잠금으로 중복 예매를 방지하고 결제 장애, 실시간 좌석 동기화, 취소와 검표 경합을 처리하는 이유와 제약을 정리했습니다.",
  },
  api: {
    path: "/docs?section=api",
    title: "공연 예매 API 설계서 · 좌석 선점, 결제, 검표",
    description:
      "SeatFlow의 역할별 HTTP API 요청과 응답, 좌석 충돌 오류, Socket.IO 실시간 좌석 변경 이벤트를 확인하세요.",
  },
  data: {
    path: "/docs?section=data",
    title: "공연 예매 데이터 모델 · Prisma 관계도",
    description:
      "공연장 좌석과 회차별 재고를 분리한 PostgreSQL 구조, 선점과 주문의 관계, 티켓 발급에 필요한 유일 제약을 설명합니다.",
  },
};
export type PublicId = keyof typeof publicPages;
export function publicMetadata(id: PublicId): Metadata {
  const { title, description, path } = publicPages[id];
  const url = new URL(path, site);
  return {
    title,
    description,
    robots: { index: true, follow: true },
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      locale: "ko_KR",
      siteName: "SeatFlow",
      title,
      description,
      url,
      images: [new URL("/seatflow-share.png", site)],
    },
  };
}
