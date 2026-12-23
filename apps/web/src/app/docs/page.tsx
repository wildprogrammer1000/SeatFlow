import BrandIcon from "../BrandIcon";
import Link from "next/link";
import { publicPages, publicMetadata } from "../publicPages";
import { PageSchema } from "../PageSchema";
import {
  ArrowDown,
  ArrowLeft,
  BookOpen,
  Boxes,
  ChevronDown,
  Database,
  Globe,
  Layers,
  Network,
  Server,
  Waypoints,
  Braces,
  Workflow,
} from "lucide-react";
import { decisions, groups, models } from "./reference";
import s from "./docs.module.css";

function Diagrams() {
  return (
    <>
      <h2>시스템 구성도</h2>
      <figure className={s.canvas}>
        <div className={s.node}>
          <Globe />
          Next.js<small>관객 · 기획자 · 현장 직원</small>
        </div>
        <div className={s.edge}>
          <ArrowDown /> HTTP /api · Socket.IO /api/live
        </div>
        <div className={s.node}>
          <Server />
          NestJS<small>권한 확인 · 예매 처리 · 실시간 알림</small>
        </div>
        <div className={s.branches}>
          {(
            [
              [Database, "PostgreSQL", "Prisma · 주문과 재고"],
              [Layers, "Redis", "Lua · 입장 대기열"],
              [Boxes, "결제 모듈", "모의 결제 / Stripe 테스트"],
            ] as const
          ).map(([Icon, title, note]) => (
            <div key={title}>
              <ArrowDown />
              <div className={s.node}>
                <Icon />
                {title}
                <small>{note}</small>
              </div>
            </div>
          ))}
        </div>
      </figure>
      <p>
        좌석의 판매 여부는 PostgreSQL에서 결정한다. Redis 입장권은 좌석 선택
        화면에 들어갈 권한일 뿐, 특정 좌석을 확보했다는 뜻은 아니다.
      </p>
      <h2>예매부터 입장까지</h2>
      <ol className={s.steps}>
        {[
          [
            "공연과 회차 선택",
            "관객이 공연을 고르면 서버가 회차별 판매 상태와 잔여 좌석 수를 반환한다.",
          ],
          [
            "대기열 입장",
            "정원이 설정된 회차에서는 Redis가 빈자리만큼 대기자를 순서대로 입장시킨다. 서버는 신규 선점 때 입장권을 다시 확인한다.",
          ],
          [
            "좌석 선점",
            "관객이 1~4석을 선택하면 서버가 회차를 잠그고 전부 확보하거나 전부 거절한다. 선점은 최대 5분이며 판매 마감 시각을 넘지 않는다.",
          ],
          [
            "결제와 발권",
            "주문을 저장한 뒤 결제를 요청한다. 승인되면 좌석별 티켓 번호를 만들고, 거절되면 재고를 돌려놓는다.",
          ],
          [
            "현장 검표",
            "배정된 직원이 QR의 티켓 번호를 제출하면 서버가 유효성을 확인하고 사용 시각을 기록한다.",
          ],
        ].map(([title, note]) => (
          <li key={title}>
            <strong>{title}</strong>
            <p>{note}</p>
          </li>
        ))}
      </ol>
      <h2>회차 좌석의 상태 전이</h2>
      <div className={s.flow}>
        <b>AVAILABLE</b> → 선점 → <b>HELD</b> → 승인 → <b>SOLD</b>
      </div>
      <p>
        선점 만료·해제 또는 결제 거절 시 HELD에서 AVAILABLE로 돌아간다. 판매된
        좌석은 환불이 확정되면 다시 AVAILABLE이 된다.
      </p>
    </>
  );
}
function Decisions() {
  return (
    <>
      {decisions.map(([title, ...notes], i) => (
        <article key={title}>
          <span className={s.tag}>ADR-00{i + 1}</span>
          <h2>{title}</h2>
          {notes.map((note, j) => (
            <div key={note}>
              <strong>{["문제", "결정", "결과와 제약"][j]}</strong>
              <p>{note}</p>
            </div>
          ))}
        </article>
      ))}
    </>
  );
}
function Api() {
  return (
    <>
      <h2>호출 규칙</h2>
      <p>
        웹 기준 기본 경로는 <code>/api</code>다. POST 본문은 JSON으로 전송하며
        로그인 후에는 <code>sf_session</code> 쿠키로 인증한다. 경로의 :id는 대상
        ID로 바꾼다. 별도 표시가 없으면 성공 응답은 200이다.
      </p>
      <h2>예시 · 좌석 두 개 선점</h2>
      <pre>{`POST /api/showtimes/show-1/holds
Content-Type: application/json

{"seatIds":["ss-1","ss-2"]}

201 Created
{
  "hold": {
    "id": "hold-example",
    "expiresAt": "2026-12-18T10:05:00.000Z",
    "seatIds": ["ss-1","ss-2"]
  },
  "serverNow": "2026-12-18T10:00:00.000Z"
}`}</pre>
      <p>
        예시 ID 대신 좌석 현황 응답의 seats[].id를 보낸다. 하나라도 충돌하면 409
        응답의 conflicts 배열에서 해당 ID를 확인하고 다시 선택한다.
      </p>
      {groups.map(([title, items]) => (
        <section key={title}>
          <h2>{title}</h2>
          {items.map(([method, path, label, input, output]) => (
            <details key={method + path}>
              <summary>
                <b data-method={method}>{method}</b>
                <code>{path}</code>
                <span>{label}</span>
                <ChevronDown size={16} />
              </summary>
              <dl>
                <dt>요청</dt>
                <dd>{input}</dd>
                <dt>응답</dt>
                <dd>{output}</dd>
              </dl>
            </details>
          ))}
        </section>
      ))}
      <h2>실시간 좌석 동기화</h2>
      <p>
        운영 웹에서는 Socket.IO 경로 <code>/api/live</code>에 세션 쿠키와
        auth.showId로 연결한다. head는 showId와 revision을, seats는 여기에
        changes 배열(좌석 id와 status)을 더해 전달한다.
      </p>
      <h2>오류 처리</h2>
      <p>
        400 입력 오류 · 401 인증 필요 · 403 권한 없음 · 404 대상 없음 · 409 상태
        충돌 · 410 선점 만료 또는 종료 · 429 QUEUED 입장 대기 · 503 대기열 연결
        실패
      </p>
    </>
  );
}
function Data() {
  return (
    <>
      <h2>관계도</h2>
      <div className={s.relations}>
        {[
          "User 1 ── N Session",
          "Venue 1 ── N LayoutVersion 1 ── N Seat",
          "Performance 1 ── N Showtime N ── 1 LayoutVersion",
          "Showtime 1 ── N ShowSeat N ── 1 Seat",
          "User 1 ── N Hold N ── 1 Showtime",
          "Hold 1 ── N HoldItem N ── 1 ShowSeat",
          "Hold 1 ── 0..1 Order",
          "Order 1 ── N OrderItem N ── 1 ShowSeat",
        ].map((line) => (
          <code key={line}>{line}</code>
        ))}
      </div>
      <p>
        1은 하나, N은 여러 개, 0..1은 없거나 하나를 뜻한다. 같은 공연장 A1이라도
        회차가 다르면 별개의 ShowSeat로 가격과 판매 상태를 관리한다.
      </p>
      <h2>필드 읽는 법</h2>
      <p>
        식별자와 외래키는 문자열(String), 가격과 금액은 원 단위 정수(Int),
        시각은 DateTime이다. 공개 여부와 판매 중단 여부는 Boolean으로 저장한다.
        아래 목록은 주요 필드만 보여 준다.
      </p>
      <h2>상태 값</h2>
      <dl>
        <dt>ShowSeat</dt>
        <dd>AVAILABLE · HELD · SOLD</dd>
        <dt>Hold</dt>
        <dd>ACTIVE · EXPIRED · RELEASED · CONVERTED</dd>
        <dt>Order</dt>
        <dd>PENDING · PAID · FAILED · REFUND_PENDING · CANCELED</dd>
      </dl>
      {models.map(([title, items]) => (
        <section key={title}>
          <h2>{title}</h2>
          {items.map(([name, fields, note]) => (
            <article key={name}>
              <strong>{name}</strong>
              <code className={s.fields}>{fields}</code>
              <p>{note}</p>
            </article>
          ))}
        </section>
      ))}
    </>
  );
}
const pages = [
  [
    "diagram",
    "다이어그램",
    Network,
    "서비스 구성과 관객이 좌석을 선택해 입장하기까지의 흐름을 살펴본다.",
    Diagrams,
  ],
  [
    "adr",
    "ADR",
    BookOpen,
    "아키텍처 결정 기록(Architecture Decision Record). 현재 구현을 바탕으로 각 결정의 배경과 제약을 정리했다.",
    Decisions,
  ],
  [
    "api",
    "API 설계서",
    Braces,
    "역할별 경로를 펼치면 요청 조건과 주요 응답 필드를 확인할 수 있다.",
    Api,
  ],
  [
    "data",
    "데이터 모델",
    Waypoints,
    "Prisma 모델의 관계와 주요 필드, 무결성 제약을 정리했다. ?는 값이 없어도 되는 필드다.",
    Data,
  ],
] as const;
type Props = { searchParams: Promise<{ section?: string | string[] }> };
async function selected({ searchParams }: Props) {
  const { section } = await searchParams;
  return pages.find(([id]) => id === section) ?? pages[0];
}
export async function generateMetadata(props: Props) {
  const [id] = await selected(props);
  return publicMetadata(id);
}
export default async function Docs(props: Props) {
  const [current, title, , intro, Content] = await selected(props);
  return (
    <div className={s.docs}>
      <header>
        <div>
          <Link href="/">
            <BrandIcon />
            SeatFlow
          </Link>
          <Link href="/">
            <ArrowLeft size={16} />
            공연 찾기
          </Link>
        </div>
      </header>
      <div className={s.layout}>
        <nav aria-label="설계 문서">
          <div>
            <Workflow size={18} />
            설계 문서
          </div>
          {pages.map(([id, name, Icon]) => (
            <Link
              key={id}
              href={publicPages[id].path}
              aria-current={id === current ? "page" : undefined}
            >
              <Icon size={18} />
              {name}
            </Link>
          ))}
        </nav>
        <main key={current}>
          <PageSchema id={current} />
          <h1>{title}</h1>
          <p>{intro}</p>
          <Content />
        </main>
      </div>
    </div>
  );
}
