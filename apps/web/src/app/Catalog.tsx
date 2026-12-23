"use client";
import BrandIcon from "./BrandIcon";
import { Suspense, useState, useRef } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
  useMutation,
} from "@tanstack/react-query";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  Search,
  UserRound,
  X,
  MapPin,
  Clock3,
  Check,
} from "lucide-react";
import "./catalog.css";
import dynamic from "next/dynamic";
const Gate = dynamic(() => import("./Gate"), { ssr: false });
const SeatPicker = dynamic(() => import("./SeatPicker"), {
  ssr: false,
  loading: () => <p role="status">좌석을 불러오는 중…</p>,
});

import { api, type User } from "./accountApi";
import { AccountMenu, Profile } from "./Profile";
const labels = {
  OPEN: "예매 가능",
  SOLD_OUT: "매진",
  UPCOMING: "판매 전",
  CLOSED: "판매 종료",
};
type Show = {
  queueLimit: number;
  id: string;
  venue: string;
  startsAt: string;
  opensAt: string;
  remaining: number;
  total: number;
  minPrice: number;
  status: keyof typeof labels;
};
export type EventInfo = {
  poster?: string | null;
  id: string;
  title: string;
  genre: string;
  description: string;
  minutes: number;
  shows: Show[];
};
const date = (iso: string) =>
  new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const when = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
const won = (price: number) => price.toLocaleString("ko-KR") + "원";
function Poster({ event }: { event: EventInfo }) {
  if (event.poster)
    return (
      <div className="print">
        <img
          src={event.poster}
          alt=""
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      </div>
    );
  const text: Record<string, string> = {
    midnight: "Midnight\nJazz Club",
    forest: "Sound of\nthe Forest",
    orbit: "ORBIT\nLIVE",
    keys: "Winter\nPiano",
  };
  return (
    <div className={"print " + event.id} aria-hidden="true">
      <i />
      <b>{text[event.id] || event.title}</b>
      <span>SEATFLOW &nbsp; / &nbsp; LIVE SESSION</span>
    </div>
  );
}
function Account({
  user,
  open,
  dialog,
  onFinish,
}: {
  user?: User | null;
  open: () => void;
  dialog: React.RefObject<HTMLDialogElement | null>;
  onFinish: (profile?: User | null) => void;
}) {
  const client = useQueryClient();
  const [signup, setSignup] = useState(false);
  const [username, setUsername] = useState("guest");
  const [error, setError] = useState("");
  const check = useMutation({
    mutationFn: (username: string) =>
      api<{ username: string; available: boolean }>("auth/check-username", {
        username,
      }),
  });
  const valid = /^[A-Za-z0-9_]{3,24}$/.test(username);
  const checked =
    check.data?.username === username.toLowerCase() && check.data.available;
  const auth = useMutation({
    mutationFn: (fields: object | null) =>
      fields
        ? api<User>(signup ? "auth/signup" : "auth/login", fields)
        : api("auth/logout", {}).then(() => null),
    onSuccess: (profile) => {
      client.setQueryData(["me"], profile);
      client.removeQueries({ queryKey: ["inventory"] });
      dialog.current?.close();
      onFinish(profile);
    },
    onError: (err) => {
      if (signup) check.reset();
      setError(err.message);
    },
  });
  function switchMode(next: boolean) {
    setSignup(next);
    setUsername(next ? "" : "guest");
    check.reset();
    setError("");
  }
  return (
    <>
      {user ? (
        <>
          <AccountMenu
            user={user}
            busy={auth.isPending}
            logout={() => auth.mutate(null)}
          />
          {auth.isError && <span role="alert">로그아웃 실패</span>}
        </>
      ) : (
        <>
          <button onClick={open}>
            <UserRound />
            로그인
          </button>
          <button
            className="join"
            onClick={() => {
              switchMode(true);
              open();
            }}
          >
            회원가입
          </button>
        </>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="account-title"
        onCancel={(e) => {
          if (auth.isPending) e.preventDefault();
        }}
        onClose={(event) => {
          event.currentTarget.querySelector("form")?.reset();
          switchMode(false);
          auth.reset();
          onFinish();
        }}
      >
        <button
          aria-label="닫기"
          className="close"
          disabled={auth.isPending}
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <h2 id="account-title">{signup ? "회원가입" : "로그인"}</h2>
        <p>
          {signup
            ? "관객 계정을 만들어 공연을 만나보세요."
            : "선택한 회차의 좌석을 확인하세요."}
        </p>
        <form
          key={String(signup)}
          onSubmit={(e) => {
            e.preventDefault();
            if (auth.isPending || (signup && !checked)) return;
            const fields = new FormData(e.currentTarget);
            if (signup && fields.get("confirm") !== fields.get("password")) {
              setError("비밀번호가 일치하지 않습니다.");
              return;
            }
            fields.delete("confirm");
            setError("");
            auth.mutate(Object.fromEntries(fields));
          }}
        >
          <fieldset disabled={auth.isPending}>
            <label htmlFor="account-id">아이디</label>
            <div className="idrow">
              <input
                id="account-id"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={24}
                value={username}
                aria-describedby={signup ? "id-result" : undefined}
                onChange={(e) => {
                  setUsername(e.target.value);
                  check.reset();
                  setError("");
                }}
              />
              {signup && (
                <button
                  type="button"
                  disabled={!valid || check.isPending || checked}
                  onClick={() => {
                    setError("");
                    check.mutate(username);
                  }}
                >
                  {check.isPending
                    ? "확인 중…"
                    : checked
                      ? "확인 완료"
                      : "중복 확인"}
                </button>
              )}
            </div>
            {signup && (
              <>
                <p
                  id="id-result"
                  role="status"
                  className={
                    checked
                      ? "ok"
                      : check.isError || check.data || (!valid && username)
                        ? "invalid"
                        : ""
                  }
                >
                  {check.isError
                    ? check.error.message
                    : checked
                      ? "사용 가능한 아이디입니다."
                      : check.data
                        ? "이미 사용 중인 아이디입니다."
                        : valid
                          ? "아이디 중복 확인을 해주세요."
                          : "영문, 숫자, 밑줄(_) 3~24자 · 대소문자 구분 없음"}
                </p>
                <label>
                  이름
                  <input
                    name="name"
                    autoComplete="name"
                    maxLength={30}
                    required
                  />
                </label>
              </>
            )}
            <label>
              비밀번호
              <input
                name="password"
                type="password"
                autoComplete={signup ? "new-password" : "current-password"}
                required
                minLength={signup ? 8 : 1}
                maxLength={128}
                placeholder={signup ? "8자 이상" : undefined}
                defaultValue={signup ? "" : "seatflow-demo"}
              />
            </label>
            {signup && (
              <label>
                비밀번호 확인
                <input
                  name="confirm"
                  type="password"
                  autoComplete="new-password"
                  required
                  maxLength={128}
                />
              </label>
            )}
            {error && <p role="alert">{error}</p>}
            <button
              disabled={auth.isPending || (signup && !checked)}
              className="primary"
            >
              {auth.isPending
                ? "처리 중…"
                : signup
                  ? "가입하고 로그인"
                  : "로그인"}
            </button>
          </fieldset>
        </form>
        {!signup && (
          <p className="hint">
            체험용 관객 계정이 입력되어 있습니다. 예매 내역은 로그아웃 또는
            8시간 후 사라집니다.
          </p>
        )}
        <button
          className="switch"
          disabled={auth.isPending}
          onClick={() => switchMode(!signup)}
        >
          {signup ? "이미 계정이 있으신가요? 로그인" : "처음이신가요? 회원가입"}
        </button>
      </dialog>
    </>
  );
}
function unavailable(show: Show) {
  return show.status === "UPCOMING"
    ? when(show.opensAt) + " 판매 시작"
    : labels[show.status] + "된 회차입니다.";
}
function Status({ show }: { show: Show }) {
  return <span className={"badge " + show.status}>{labels[show.status]}</span>;
}
type Booking = {
  status: "PENDING" | "FAILED" | "PAID" | "REFUND_PENDING" | "CANCELED";
  used: number;
  refundFailed: boolean;
  ended: boolean;
  labels: string[];
  paymentMethod: string;
  createdAt: string | null;
  id: string;
  booking: string;
  amount: number;
  count: number;
  showId: string;
  startsAt: string;
  performance: { title: string; id: string };
};
function Tickets({ userId, history }: { userId: string; history: boolean }) {
  const params = useSearchParams(),
    router = useRouter();
  const path = history ? "orders" : "tickets";
  const from = params.get("from") || "",
    to = params.get("to") || "",
    state = params.get("state") || "";
  function filter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace("/?" + next, { scroll: false });
  }
  function status(t: Booking) {
    if (t.status === "CANCELED") return "취소 완료";
    if (t.status === "REFUND_PENDING") return "환불 확인 중";
    if (t.used) return t.used === t.count ? "입장 완료" : "일부 입장";
    if (t.refundFailed) return "환불 실패";
    return t.status === "FAILED"
      ? "승인 거절"
      : t.status === "PENDING"
        ? "결제 확인 중"
        : t.ended
          ? "공연 종료"
          : "예매 완료";
  }
  const tickets = useQuery({
    queryKey: [path, userId],
    queryFn: () => api<Booking[]>(path),
    refetchInterval: (q) =>
      q.state.data?.some((t) =>
        ["PENDING", "REFUND_PENDING"].includes(t.status),
      )
        ? 1000
        : 30000,
    gcTime: 0,
  });
  if (tickets.isPending) return <p>티켓을 불러오는 중…</p>;
  if (tickets.isError)
    return (
      <button className="notice" onClick={() => tickets.refetch()}>
        티켓을 불러오지 못했습니다. 다시 조회
      </button>
    );
  const rows = tickets.data.filter(
    (t) =>
      !history ||
      ((!state || status(t) === state) &&
        (!from || date(t.startsAt) >= from) &&
        (!to || date(t.startsAt) <= to)),
  );
  return (
    <>
      {history && (
        <div className="orderFilters">
          <label>
            공연 시작일
            <input
              type="date"
              value={from}
              onChange={(e) => filter("from", e.target.value)}
            />
          </label>
          <label>
            공연 종료일
            <input
              type="date"
              value={to}
              onChange={(e) => filter("to", e.target.value)}
            />
          </label>
          <label>
            결제·공연 상태
            <select
              value={state}
              onChange={(e) => filter("state", e.target.value)}
            >
              <option value="">전체</option>
              {[
                "예매 완료",
                "공연 종료",
                "결제 확인 중",
                "승인 거절",
                "환불 확인 중",
                "취소 완료",
                "환불 실패",
                "일부 입장",
                "입장 완료",
              ].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <Link replace href="/?step=history">
            초기화
          </Link>
        </div>
      )}
      {!rows.length && (
        <p className="notice">
          {!history
            ? "관람 예정인 티켓이 없습니다."
            : from && to && from > to
              ? "종료일을 시작일 이후로 설정하세요."
              : "해당하는 예매 내역이 없습니다."}
        </p>
      )}
      {rows.map((t) => {
        const params = new URLSearchParams({
          performance: t.performance.id,
          showtime: t.showId,
          step: "seats",
          booking: t.booking,
        });
        return (
          <Link className="showrow ticketRow" key={t.id} href={"/?" + params}>
            <div>
              <strong>{t.performance.title}</strong>{" "}
              <span className={"orderState " + t.status}>{status(t)}</span>
              <p>
                {date(t.startsAt).slice(0, 4)}년 {when(t.startsAt)} ·{" "}
                {t.labels.join(", ")} ({t.count}매) ·{" "}
                {t.status !== "PAID" && "요청 금액 "}
                {won(t.amount)}
              </p>
              {history && (
                <p>
                  {t.createdAt && "주문일 " + date(t.createdAt) + " · "}
                  {t.paymentMethod === "CARD" ? "신용카드" : "간편결제"}
                </p>
              )}
              <p>
                {t.status === "PAID" ? "예매" : "주문"} 번호 {t.id}
              </p>
            </div>
            <ArrowUpRight />
          </Link>
        );
      })}
    </>
  );
}
type Initial = { events?: EventInfo[]; event?: EventInfo };
function Catalog({ events, event }: Initial) {
  const params = useSearchParams(),
    router = useRouter();
  const q = params.get("q") || "",
    day = params.get("date") || "",
    id = params.get("performance"),
    sid = params.get("showtime");
  const filters = new URLSearchParams();
  if (q) filters.set("q", q);
  if (day) filters.set("date", day);
  function href(performance?: string, showtime?: string) {
    const url = new URLSearchParams(filters);
    if (performance) url.set("performance", performance);
    if (showtime) url.set("showtime", showtime);
    return url.size ? "/?" + url : "/";
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const pendingBooking = useRef<string | null>(null);
  const open = () => dialog.current?.showModal();
  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => api<User | null>("auth/me"),
    refetchInterval: 60000,
  });
  const step = params.get("step");
  const history = step === "history";
  const profilePage = step === "profile";
  const accountPage = (profilePage || history || step === "tickets") && !id;
  const list = useQuery({
    queryKey: ["list", q, day],
    initialData: !q && !day ? events : undefined,
    queryFn: () => api<EventInfo[]>("performances?" + filters),
    enabled: !id && !accountPage,
    refetchInterval: 30000,
  });
  const detail = useQuery({
    queryKey: ["event", id],
    initialData: event?.id === id ? event : undefined,
    queryFn: () => api<EventInfo>("performances/" + encodeURIComponent(id!)),
    enabled: !!id,
    refetchInterval: step === "seats" ? false : 30000,
  });
  const item = detail.data;
  const active = item?.shows.find((s) => s.id === sid);
  const result = id ? detail : list;
  const selecting = params.get("step") === "seats" && !!active && !!item;
  const canBook =
    active?.status === "OPEN" && (!me.data || me.data.role === "AUDIENCE");
  const detailUrl = href(item?.id, active?.id);
  function book() {
    if (!canBook) return;
    const destination = detailUrl + "&step=seats";
    if (me.data) router.push(destination);
    else {
      pendingBooking.current = destination;
      open();
    }
  }
  function finishLogin(profile?: User | null) {
    if (profile === null && accountPage) router.replace("/");
    const destination = pendingBooking.current;
    pendingBooking.current = null;
    if (
      profile?.role === "AUDIENCE" &&
      destination === detailUrl + "&step=seats"
    )
      router.push(destination);
  }
  return (
    <main className="catalog">
      <header>
        <div>
          <Link className="brand" href="/">
            <BrandIcon />
            SeatFlow
          </Link>
          <nav>
            {me.data?.role === "STAFF" && (
              <Link className="studioLink" href="/?step=gate">
                입장 관리
              </Link>
            )}
            {me.data?.role === "ORGANIZER" && (
              <Link className="studioLink" href="/admin">
                공연 관리
              </Link>
            )}
            {!me.data && <Link href="/journey">시나리오 체험</Link>}
            <Account
              user={me.data}
              open={open}
              dialog={dialog}
              onFinish={finishLogin}
            />
          </nav>
        </div>
      </header>
      <div className="content">
        {step === "gate" ? (
          me.data?.role === "STAFF" ? (
            <Gate />
          ) : (
            <p>입장 담당자로 로그인해 주세요.</p>
          )
        ) : accountPage ? (
          <section>
            <Link className="return" href="/">
              <ArrowLeft />
              공연 목록
            </Link>
            <h1>
              {profilePage ? "마이페이지" : history ? "예매 내역" : "내 티켓"}
            </h1>
            {me.isPending ? (
              <p>로그인 상태 확인 중…</p>
            ) : profilePage && me.data ? (
              <Profile key={me.data.id} user={me.data} />
            ) : !profilePage && me.data?.role === "AUDIENCE" ? (
              <Tickets history={history} userId={me.data.id} />
            ) : !me.data ? (
              <button className="primary" onClick={open}>
                {profilePage
                  ? "로그인하고 마이페이지 보기"
                  : history
                    ? "로그인하고 예매 내역 보기"
                    : "로그인하고 티켓 보기"}
              </button>
            ) : (
              <p>관객 계정으로 로그인해 주세요.</p>
            )}
          </section>
        ) : !id ? (
          <>
            <div className="intro">
              <small>LIVE PERFORMANCES</small>
              <h1>공연 찾기</h1>
              <p>
                SeatFlow(시트플로우)에서 실시간 좌석 선택부터 모의 결제까지
                체험해 보세요.
              </p>
            </div>
            <form
              key={filters.toString()}
              className="search"
              onSubmit={(e) => {
                e.preventDefault();
                const values = new FormData(e.currentTarget);
                const url = new URLSearchParams();
                for (const [k, v] of values)
                  if (String(v).trim()) url.set(k, String(v).trim());
                router.push(url.size ? "/?" + url : "/");
              }}
            >
              <label>
                <Search />
                <input
                  aria-label="공연명 또는 장르"
                  name="q"
                  maxLength={80}
                  placeholder="공연명 또는 장르를 검색하세요"
                  defaultValue={q}
                />
              </label>
              <input
                type="date"
                name="date"
                aria-label="공연 날짜"
                defaultValue={day}
              />
              <button className="primary">검색</button>
            </form>
            <div className="count">
              <h2>
                {q || day ? "검색 결과" : "전체 공연"}{" "}
                <em>{list.data?.length ?? 0}</em>
              </h2>
              {(q || day) && <Link href="/">필터 초기화</Link>}
            </div>
            <div className="cards">
              {list.data?.map((event) => {
                const first = event.shows[0]!,
                  last = event.shows.at(-1)!;
                const representative =
                  event.shows.find((s) => s.status === "OPEN") ??
                  event.shows.find((s) => s.status === "UPCOMING") ??
                  first;
                return (
                  <Link
                    key={event.id}
                    href={href(event.id, day ? first.id : undefined)}
                  >
                    <Poster event={event} />
                    <div className="caption">
                      <Status show={representative} />
                      {event.genre}
                    </div>
                    <h3>{event.title}</h3>
                    <p>
                      {date(first.startsAt).replaceAll("-", ". ")}
                      {last !== first
                        ? " – " +
                          date(last.startsAt).slice(5).replace("-", ". ")
                        : ""}
                    </p>
                    <p>
                      {first.venue} · {event.minutes}분
                    </p>
                  </Link>
                );
              })}
            </div>
            {list.data?.length === 0 && (
              <div className="notice">
                조건에 맞는 공연이 없습니다.{" "}
                <Link href="/">전체 공연 보기</Link>
              </div>
            )}
          </>
        ) : selecting ? (
          <div className="booking">
            <Link className="return" replace href={detailUrl}>
              <ArrowLeft /> 공연 상세 · 회차 변경
            </Link>
            <div className="bookingHead">
              <div>
                <small>공연 예매</small>
                <h1>{item.title}</h1>
              </div>
              <div className="bookingInfo">
                <strong>
                  {item.shows.indexOf(active) + 1}회차 · {when(active.startsAt)}
                </strong>
                <p>
                  {active.venue} · {item.minutes}분
                </p>
              </div>
            </div>
            {active.status !== "OPEN" && !params.has("booking") ? (
              <p className="notice">{unavailable(active)}</p>
            ) : me.isPending ? (
              <p role="status">로그인 상태 확인 중…</p>
            ) : !me.data ? (
              <button className="primary" onClick={open}>
                로그인하고 좌석 보기
              </button>
            ) : me.data.role !== "AUDIENCE" ? (
              <p className="notice">관객 계정으로 로그인해 주세요.</p>
            ) : (
              <SeatPicker
                key={me.data.id + ":" + active.id}
                queueLimit={active.queueLimit}
                userId={me.data.id}
                endsAt={Date.parse(active.startsAt) + item.minutes * 60000}
                showId={active.id}
                booking={params.get("booking")}
                seatUrl={detailUrl + "&step=seats"}
              />
            )}
          </div>
        ) : (
          <>
            <Link className="return" href={href()}>
              <ArrowLeft /> 공연 목록
            </Link>
            {item && (
              <div className="detail">
                <div>
                  <Poster event={item} />
                </div>
                <article>
                  <small>{item.genre}</small>
                  <h1>{item.title}</h1>
                  <div className="meta">
                    <MapPin />
                    {active?.venue ?? item.shows[0]?.venue}
                    <Clock3 />
                    {item.minutes}분
                  </div>
                  <p>{item.description}</p>
                  <h2>회차 선택</h2>
                  {item.shows.map((s, i) => (
                    <Link
                      key={s.id}
                      href={href(item.id, s.id)}
                      scroll={false}
                      className="showrow"
                      aria-current={s.id === sid ? "true" : undefined}
                    >
                      <div>
                        <strong>
                          {i + 1}회차 · {when(s.startsAt)}
                        </strong>
                        <p>
                          {won(s.minPrice)}부터{" "}
                          {s.status === "OPEN" &&
                            " · 잔여 " + s.remaining + "석"}
                        </p>
                      </div>
                      {s.id === sid && <Check />}
                      <Status show={s} />
                    </Link>
                  ))}
                  {!active ? (
                    <p role="status">
                      {sid ? "유효하지 않은 회차입니다. " : ""}예매할 회차를
                      선택하세요.
                    </p>
                  ) : active.status !== "OPEN" ? (
                    <p role="status">{unavailable(active)}</p>
                  ) : me.data && me.data.role !== "AUDIENCE" ? (
                    <p role="status">관객 계정으로 로그인해 주세요.</p>
                  ) : null}
                  <button
                    className="primary reserve"
                    disabled={!canBook || me.isPending}
                    onClick={book}
                  >
                    예매하기 <ArrowUpRight aria-hidden="true" />
                  </button>
                </article>
              </div>
            )}
          </>
        )}
        {!accountPage && result.isPending && (
          <p role="status">공연을 불러오는 중…</p>
        )}
        {!accountPage && result.isError && (
          <div role="alert" className="notice">
            {result.error.message}{" "}
            <button onClick={() => result.refetch()}>다시 시도</button>
          </div>
        )}
        <footer>
          <Link href="/about">SeatFlow 소개 ↗</Link>
          <Link href="/docs">설계 문서 ↗</Link>
          <Link href="/journey">예매 시나리오 체험 ↗</Link>
          <Link href="/demo">좌석 체험 데모 ↗</Link>
        </footer>
      </div>
    </main>
  );
}
export default function CatalogApp(initial: Initial) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <Suspense fallback={<p>공연을 불러오는 중…</p>}>
        <Catalog {...initial} />
      </Suspense>
    </QueryClientProvider>
  );
}
