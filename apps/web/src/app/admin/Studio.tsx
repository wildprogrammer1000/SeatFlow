"use client";
import BrandIcon from "../BrandIcon";
import { useState } from "react";
import Link from "next/link";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useMutation,
} from "@tanstack/react-query";
import {
  CalendarDays,
  LayoutGrid,
  ChartNoAxesCombined,
  ArrowLeft,
} from "lucide-react";
import { api } from "../accountApi";
import type { Point } from "../PlanMap";
import { ToastProvider, useToast } from "../Toast";
import Editor from "./Editor";
import "./studio.css";

export type Layout = {
  id: string;
  version: number;
  venueId: string;
  venue: { name: string };
  plan: Point[] | null;
  publishedAt: string | null;
  editable: boolean;
};
type Order = {
  id: string;
  status: string;
  name: string;
  amount: number;
  labels: string[];
  used: number;
  refundFailed: boolean;
};
type Show = {
  queueLimit: number;
  id: string;
  startsAt: string;
  opensAt: string;
  closesAt: string | null;
  paused: boolean;
  layoutId: string;
  total: number;
  sold: number;
  staff: { username: string }[];
  orders: Order[];
};
type EventInfo = {
  id: string;
  title: string;
  genre: string;
  minutes: number;
  description: string;
  poster: string | null;
  visible: boolean;
  shows: Show[];
};
type Workspace = { events: EventInfo[]; layouts: Layout[] };
export type Run = (
  body: {
    action:
      | "save"
      | "delete"
      | "visibility"
      | "schedule"
      | "pause"
      | "queue"
      | "assign"
      | "layout";
    id?: string;
    visible?: boolean;
    paused?: boolean;
    publish?: boolean;
    [field: string]: unknown;
  },
  done?: (result: { id: string; venueId?: string }) => void,
) => void;
const won = (n: number) => n.toLocaleString("ko-KR") + "원";
const time = (s: string) =>
  new Date(s).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    dateStyle: "medium",
    timeStyle: "short",
  });
const name = (l: Layout) => l.venue.name + " · v" + l.version;
const revenue = (orders: Order[]) =>
  orders.reduce(
    (n, o) =>
      n + (["PAID", "REFUND_PENDING"].includes(o.status) ? o.amount : 0),
    0,
  );

function Details({ item, run }: { item?: EventInfo; run: Run }) {
  const [poster, setPoster] = useState(item?.poster ?? null),
    [error, setError] = useState("");
  return (
    <form
      className="sheet"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        run({
          action: "save",
          id: item?.id,
          ...Object.fromEntries(data),
          minutes: Number(data.get("minutes")),
          poster,
        });
      }}
    >
      <h2>{item ? "공연 정보" : "새 공연 등록"}</h2>
      <label>
        공연명
        <input
          name="title"
          required
          maxLength={100}
          defaultValue={item?.title}
        />
      </label>
      <div className="pair">
        <label>
          장르
          <input
            name="genre"
            required
            maxLength={30}
            defaultValue={item?.genre}
          />
        </label>
        <label>
          공연 시간 (분)
          <input
            name="minutes"
            type="number"
            min={1}
            max={1440}
            required
            defaultValue={item?.minutes ?? 90}
          />
        </label>
      </div>
      <label>
        상세 설명
        <textarea
          name="description"
          rows={4}
          required
          maxLength={5000}
          defaultValue={item?.description}
        />
      </label>
      <label>
        포스터 · JPG, PNG, WebP (최대 500KB)
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            if (file.size > 512000) {
              setError("500KB 이하의 이미지를 선택하세요.");
              return;
            }
            try {
              const image = await createImageBitmap(file);
              image.close();
              const reader = new FileReader();
              reader.onload = () => {
                setPoster(String(reader.result));
                setError("");
              };
              reader.readAsDataURL(file);
            } catch {
              setError("이미지를 읽을 수 없습니다.");
            }
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {poster && (
        <div className="line">
          <img src={poster} width={90} alt="포스터 미리보기" />
          <button
            type="button"
            onClick={() => {
              setError("");
              setPoster(null);
            }}
          >
            이미지 제거
          </button>
        </div>
      )}
      <div className="line">
        <button className="solid" disabled={!!error}>
          {item ? "변경 저장" : "공연 등록"}
        </button>
        {item && (
          <>
            <button
              type="button"
              onClick={() =>
                run({
                  action: "visibility",
                  id: item.id,
                  visible: !item.visible,
                })
              }
            >
              {item.visible ? "비공개 전환" : "공연 공개"}
            </button>
            <button
              className="danger"
              type="button"
              onClick={() => {
                if (confirm(item.title + " 공연을 삭제하시겠습니까?"))
                  run({ action: "delete", id: item.id });
              }}
            >
              공연 삭제
            </button>
          </>
        )}
      </div>
    </form>
  );
}
function QueueControl({
  item,
  show,
  run,
}: {
  item: EventInfo;
  show: Show;
  run: Run;
}) {
  const stats = useQuery({
    queryKey: ["queueStats", show.id, show.queueLimit],
    queryFn: () =>
      api<{ waiting: number; active: number; limit: number }>(
        "admin/showtimes/" + show.id + "/queue",
      ),
    enabled: !!show.queueLimit,
    refetchInterval: 5000,
    retry: false,
    gcTime: 0,
  });
  return (
    <form
      className="queueControl"
      onSubmit={(e) => {
        e.preventDefault();
        run({
          action: "queue",
          id: item.id,
          showId: show.id,
          limit: Number(new FormData(e.currentTarget).get("limit")),
        });
      }}
    >
      <label>
        대기열 동시 입장 인원
        <input
          key={show.queueLimit}
          type="number"
          name="limit"
          required
          min={0}
          max={500}
          defaultValue={show.queueLimit}
        />
      </label>
      <button>대기열 설정</button>
      <p>0명은 대기 없이 바로 예매합니다.</p>
      {!!show.queueLimit && (
        <strong>
          {stats.isError
            ? "대기 현황 조회 실패"
            : stats.data
              ? "대기 " +
                stats.data.waiting +
                "명 · 입장 " +
                stats.data.active +
                " / " +
                stats.data.limit +
                "명"
              : "현황 확인 중…"}
        </strong>
      )}
    </form>
  );
}
function Schedule({
  item,
  layouts,
  run,
}: {
  item: EventInfo;
  layouts: Layout[];
  run: Run;
}) {
  const versions = layouts.filter((l) => l.publishedAt);
  const [layoutId, setLayout] = useState(versions[0]?.id);
  const layout = versions.find((l) => l.id === layoutId) ?? versions[0];
  const grades = Array.from(
    new Set(
      layout?.plan?.filter((p) => !p.blocked).map((p) => p.grade) ?? ["R", "S"],
    ),
  );
  return (
    <div className="sheet">
      <h2>회차 및 가격</h2>
      {item.shows.map((s) => (
        <div className="showLine" key={s.id}>
          <div>
            <b>{time(s.startsAt)}</b>
            <p>
              {name(layouts.find((l) => l.id === s.layoutId)!)} · {s.total}석
            </p>
            <p>
              판매 {time(s.opensAt)} ~ {time(s.closesAt ?? s.startsAt)}
            </p>
            <QueueControl item={item} show={s} run={run} />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                run(
                  {
                    action: "assign",
                    id: item.id,
                    showId: s.id,
                    username: new FormData(form).get("username"),
                    remove: false,
                  },
                  () => form.reset(),
                );
              }}
            >
              <label>
                입장 담당자
                <input
                  required
                  name="username"
                  placeholder="담당자 아이디"
                  maxLength={24}
                />
              </label>
              <button>배정</button>
            </form>
            {s.staff.map((v) => (
              <button
                key={v.username}
                onClick={() =>
                  run({
                    action: "assign",
                    id: item.id,
                    showId: s.id,
                    username: v.username,
                    remove: true,
                  })
                }
              >
                {v.username} 배정 해제
              </button>
            ))}
          </div>
          <button
            onClick={() =>
              run({
                action: "pause",
                id: item.id,
                showId: s.id,
                paused: !s.paused,
              })
            }
          >
            {s.paused ? "판매 재개" : "판매 중지"}
          </button>
        </div>
      ))}
      <form
        key={item.shows.length}
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const instant = (k: string) =>
            new Date(data.get(k) + ":00+09:00").toISOString();
          run({
            action: "schedule",
            id: item.id,
            layoutId: layout?.id,
            opensAt: instant("opensAt"),
            closesAt: instant("closesAt"),
            startsAt: instant("startsAt"),
            prices: Object.fromEntries(
              grades.flatMap((g, i) =>
                data.get("grade" + i)
                  ? [[g, Number(data.get("grade" + i))]]
                  : [],
              ),
            ),
          });
        }}
      >
        <h3>회차 추가 · 한국 시간</h3>
        <label>
          게시 좌석도
          <select
            required
            value={layout?.id ?? ""}
            onChange={(e) => setLayout(e.target.value)}
          >
            {versions.map((l) => (
              <option key={l.id} value={l.id}>
                {name(l)}
              </option>
            ))}
          </select>
        </label>
        <label>
          공연 일시
          <input required name="startsAt" type="datetime-local" />
        </label>
        <div className="pair">
          <label>
            예매 시작
            <input required name="opensAt" type="datetime-local" />
          </label>
          <label>
            예매 마감
            <input required name="closesAt" type="datetime-local" />
          </label>
        </div>
        <p>
          {layout?.plan ? "비워 두면 좌석별 게시 가격을 적용합니다. " : ""}
          등록한 회차의 가격과 배치는 고정됩니다.
        </p>
        <div key={layout?.id} className="pair">
          {grades.map((g, i) => (
            <label key={g}>
              {g}석 (원)
              <input
                type="number"
                required={!layout?.plan}
                name={"grade" + i}
                min={1}
                max={100000000}
                placeholder={layout?.plan ? "게시 가격" : "가격 입력"}
              />
            </label>
          ))}
        </div>
        <button className="solid">회차 추가</button>
      </form>
    </div>
  );
}

function Panel() {
  const data = useQuery({
    queryKey: ["studio"],
    queryFn: () => api<Workspace>("admin/studio"),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [tab, setTab] = useState("공연 관리"),
    [id, setId] = useState<string>();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (body: object) =>
      api<{ id: string; venueId?: string }>("admin/studio", body),
    onError: (error) => {
      toast(error.message, "error");
    },
  });
  const run: Run = (body, done) => {
    save.mutate(body, {
      onSuccess: async (result) => {
        const refreshed = await data.refetch();
        if (refreshed.isError) {
          toast(
            "저장했지만 최신 정보를 불러오지 못했습니다. 새로고침해 주세요.",
            "warning",
          );
          return;
        }
        if (done) done(result);
        else setId(result.id);
        switch (body.action) {
          case "save":
            toast(
              body.id
                ? "공연 정보가 수정되었습니다."
                : "공연이 등록되었습니다.",
            );
            break;
          case "delete":
            toast("공연이 삭제되었습니다.");
            break;
          case "visibility":
            toast(
              body.visible
                ? "공연이 공개되었습니다."
                : "공연이 비공개로 전환되었습니다.",
              body.visible ? "success" : "info",
            );
            break;
          case "schedule":
            toast("새로운 회차가 추가되었습니다.");
            break;
          case "queue":
            toast(
              body.limit
                ? "대기열 설정을 저장했습니다."
                : "대기열을 해제했습니다.",
            );
            break;
          case "assign":
            toast(
              body.remove
                ? "담당자 배정을 해제했습니다."
                : "입장 담당자를 배정했습니다.",
            );
            break;
          case "pause":
            toast(
              body.paused
                ? "해당 회차의 판매가 중지되었습니다."
                : "해당 회차의 판매가 재개되었습니다.",
              body.paused ? "warning" : "success",
            );
            break;
          case "layout": {
            const version = refreshed.data?.layouts.find(
              (l) => l.id === result.id,
            )?.version;
            toast(
              body.publish
                ? "좌석도" +
                    (version ? " v" + version : "") +
                    " 게시가 완료되었습니다."
                : "좌석도 초안이 저장되었습니다.",
            );
          }
        }
      },
    });
  };
  const { events = [], layouts = [] } = data.data ?? {};
  const item = events.find((e) => e.id === (id ?? events[0]?.id));
  const shows = events.flatMap((e) => e.shows);
  const tabs = [
    ["공연 관리", CalendarDays],
    ["좌석 편집기", LayoutGrid],
    ["판매 현황", ChartNoAxesCombined],
  ] as const;
  return (
    <main className="studio">
      <header>
        <Link href="/">
          <BrandIcon /> SeatFlow
        </Link>
        <span>기획자 센터</span>
        <Link href="/">
          <ArrowLeft size={16} />
          공연 목록
        </Link>
      </header>
      {!data.data ? (
        <div className="sheet">
          {data.isPending ? (
            "불러오는 중…"
          ) : (
            <>
              <h2>기획자 계정으로 로그인해 주세요.</h2>
              <p>{data.error?.message}</p>
              <Link href="/">로그인하러 가기 →</Link>
            </>
          )}
        </div>
      ) : (
        <>
          <nav>
            {tabs.map(([title, Icon]) => (
              <button
                key={title}
                disabled={save.isPending || data.isFetching}
                aria-pressed={tab === title}
                onClick={() => {
                  setTab(title);
                  save.reset();

                  void data.refetch();
                }}
              >
                <Icon size={18} />
                {title}
              </button>
            ))}
          </nav>
          <div className="line">
            <h1>{tab}</h1>
            {tab === "공연 관리" && (
              <button
                className="solid"
                disabled={save.isPending || data.isFetching}
                onClick={() => {
                  setId("");

                  save.reset();
                }}
              >
                ＋ 새 공연
              </button>
            )}
          </div>
          {save.isPending && <p role="status">저장 중…</p>}
          <fieldset disabled={save.isPending || data.isFetching}>
            {tab === "공연 관리" ? (
              <div className="manage">
                <aside>
                  {events.map((e) => (
                    <button
                      key={e.id}
                      aria-pressed={item?.id === e.id}
                      onClick={() => {
                        setId(e.id);
                        save.reset();
                      }}
                    >
                      <strong>{e.title}</strong>
                      <span>
                        {e.visible ? "공개" : "비공개"} · {e.shows.length}개
                        회차
                      </span>
                    </button>
                  ))}
                </aside>
                <div className="columns">
                  <Details
                    key={item?.id + ":" + item?.poster}
                    item={item}
                    run={run}
                  />
                  {item ? (
                    <Schedule
                      key={"schedule:" + item.id}
                      item={item}
                      layouts={layouts}
                      run={run}
                    />
                  ) : (
                    <div className="sheet">
                      <h2>등록 순서</h2>
                      <p>1. 공연 정보를 입력한 뒤 등록하세요.</p>
                      <p>
                        2. 좌석 편집기에서 배치를 게시하거나 기존 좌석도로
                        회차를 추가하세요.
                      </p>
                      <p>3. 공연을 공개하면 관객이 예매할 수 있습니다.</p>
                    </div>
                  )}
                </div>
              </div>
            ) : tab === "좌석 편집기" ? (
              <Editor layouts={layouts} run={run} />
            ) : (
              <>
                <div className="stats">
                  {[
                    ["담당 공연", events.length + "개"],
                    ["판매 좌석", shows.reduce((n, s) => n + s.sold, 0) + "석"],
                    [
                      "테스트 매출",
                      won(revenue(shows.flatMap((s) => s.orders))),
                    ],
                  ].map(([label, value]) => (
                    <div className="sheet" key={label}>
                      <p>{label}</p>
                      <h2>{value}</h2>
                    </div>
                  ))}
                </div>
                <button
                  onClick={async () => {
                    const result = await data.refetch();
                    if (result.isError)
                      toast("판매 현황을 불러오지 못했습니다.", "error");
                    else toast("최신 판매 현황을 불러왔습니다.");
                  }}
                >
                  {data.isFetching ? "조회 중…" : "새로고침"}
                </button>
                {events.map((e) =>
                  e.shows.map((s) => (
                    <details className="sheet" key={s.id}>
                      <summary>
                        <strong>
                          {e.title} · {time(s.startsAt)}
                        </strong>
                        <p>
                          {s.paused ? "판매 중지 · " : ""}판매 {s.sold} /{" "}
                          {s.total}석 ({Math.round((100 * s.sold) / s.total)}%)
                          · {won(revenue(s.orders))} · 주문 {s.orders.length}건
                          <br />
                          취소{" "}
                          {
                            s.orders.filter((o) => o.status === "CANCELED")
                              .length
                          }
                          건 · 환불 확인 중{" "}
                          {
                            s.orders.filter(
                              (o) => o.status === "REFUND_PENDING",
                            ).length
                          }
                          건 · 입장 {s.orders.reduce((n, o) => n + o.used, 0)}명
                        </p>
                        <progress max={s.total} value={s.sold} />
                      </summary>
                      {s.orders.map((o) => (
                        <div key={o.id} className="showLine">
                          <b>
                            {o.name} · {o.labels.join(", ")}
                          </b>
                          <span>
                            {o.status === "REFUND_PENDING"
                              ? "환불 확인 중"
                              : o.status === "CANCELED"
                                ? "취소 완료"
                                : o.refundFailed
                                  ? "환불 실패"
                                  : o.status === "PAID"
                                    ? "결제 완료"
                                    : o.status === "FAILED"
                                      ? "승인 거절"
                                      : "확인 중"}{" "}
                            · {won(o.amount)}
                          </span>
                        </div>
                      ))}
                    </details>
                  )),
                )}
              </>
            )}
          </fieldset>
        </>
      )}
    </main>
  );
}
export default function Studio() {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <Panel />
      </ToastProvider>
    </QueryClientProvider>
  );
}
