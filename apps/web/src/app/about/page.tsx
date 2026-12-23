import BrandIcon from "../BrandIcon";
import Link from "next/link";
import { ArrowRight, ScanLine, Armchair, PanelsTopLeft } from "lucide-react";
import { PageSchema } from "../PageSchema";
import { publicMetadata, publicPages } from "../publicPages";
import s from "./about.module.css";

export const metadata = publicMetadata("about");
const roles = [
  [
    Armchair,
    "관객",
    "원하는 공연과 회차를 골라 좌석을 최대 4개까지 선택하세요. 선점 후 최대 5분 안에 모의 결제를 마치면 내 티켓에 좌석별 QR 코드가 생깁니다.",
  ],
  [
    PanelsTopLeft,
    "기획자",
    "공연장 좌석도와 등급별 가격을 정하고 회차를 공개합니다. 예매 대기열의 입장 정원을 조절하고 판매와 환불 현황을 확인합니다.",
  ],
  [
    ScanLine,
    "현장 직원",
    "배정된 회차에서 QR 코드나 티켓 번호로 입장을 처리합니다. 이미 사용한 티켓을 다시 제시하면 중복 입장을 차단합니다.",
  ],
] as const;
export default function About() {
  return (
    <main className={s.about}>
      <PageSchema id="about" />
      <Link className={s.brand} href="/">
        <BrandIcon /> SeatFlow
      </Link>
      <section className={s.hero}>
        <small>프로젝트 소개</small>
        <h1>SeatFlow(시트플로우)</h1>
        <p>
          공연 좌석을 고르는 순간부터 공연장에 입장할 때까지, 예매 과정을 직접
          경험하는 실시간 공연 예매 시스템입니다. 예시 공연과 테스트 결제를
          사용하므로 실제 요금은 청구되지 않습니다.
        </p>
        <Link href="/">
          공연 찾아보기 <ArrowRight size={17} />
        </Link>
      </section>
      <h2>하나의 공연, 세 가지 역할</h2>
      <div className={s.roles}>
        {roles.map(([Icon, title, text]) => (
          <article key={title}>
            <Icon />
            <h3>{title}</h3>
            <p>{text}</p>
          </article>
        ))}
      </div>
      <h2>두 사람이 동시에 같은 좌석을 고르면?</h2>
      <p>
        좌석을 눌러 선택하는 것만으로는 자리가 확보되지 않습니다. 두 관객이 같은
        회차의 A1을 선택하고 ‘선택 완료’를 누르면 서버는 PostgreSQL에서 회차를
        잠그고 순서대로 재고를 확인합니다. 먼저 선점한 관객만 결제를 진행할 수
        있고 다른 관객은 좌석을 다시 선택해야 합니다.
      </p>
      <p>
        Redis 대기열은 좌석 선택 화면에 들어가는 인원을 조절합니다. 입장 순번과
        실제 좌석 확보는 별개입니다. 좌석이 선점되거나 다시 풀리면 Socket.IO가
        같은 회차를 보고 있는 관객에게 변경 사항을 전달합니다.
      </p>
      <nav aria-label="설계 문서">
        {(["diagram", "adr", "api", "data"] as const).map((id) => (
          <Link key={id} href={publicPages[id].path}>
            {publicPages[id].title}
            <ArrowRight size={16} />
          </Link>
        ))}
      </nav>
      <h2>방문 통계 안내</h2>
      <p>
        SeatFlow는 서비스 이용 흐름을 파악하기 위해 Google 애널리틱스(GA4)를
        사용합니다. 방문 통계에는 분석 쿠키, 화면 종류, 유입 사이트, 기기 및
        브라우저 정보가 사용됩니다. 검색어와 예매 번호는 페이지 주소에서
        제외하며 광고 개인 최적화는 사용하지 않습니다. 브라우저에서 분석 쿠키를
        차단하거나{" "}
        <a
          href="https://tools.google.com/dlpage/gaoptout"
          style={{ display: "inline", textDecoration: "underline" }}
        >
          Google 애널리틱스 차단 도구
        </a>
        를 사용할 수 있습니다.
      </p>
    </main>
  );
}
