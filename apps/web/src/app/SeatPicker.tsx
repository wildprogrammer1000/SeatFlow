"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { io } from "socket.io-client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { Timer, CheckCircle2, CreditCard, Smartphone } from "lucide-react";

import { api } from "./accountApi";
import WaitingRoom from "./WaitingRoom";
import PlanMap, { type Point } from "./PlanMap";
type Seat = {
  id: string;
  label: string;
  grade: string;
  price: number;
  status: "AVAILABLE" | "HELD" | "SOLD";
};
type Hold = { id: string; expiresAt: string; seatIds: string[] };
type Delta = {
  showId: string;
  revision: number;
  changes: Pick<Seat, "id" | "status">[];
};
type Snapshot = {
  remainingMs: number;
  provider: string;
  revision: number;
  closesAt: string;
  serverNow: string;
  startsAt: string;
  hold: Hold | null;
  receipt: {
    id: string;
    holdId: string;
    status: "PAID" | "PENDING" | "FAILED" | "REFUND_PENDING" | "CANCELED";
    provider: string;
    refundFailed: boolean;
    refundedAt: string | null;
    checkBy: string | null;
    resolvedAt: string | null;
    paymentMethod: string;
    amount: number;
    items: {
      showSeatId: string;
      ticketId: string | null;
      usedAt: string | null;
      price: number;
    }[];
  } | null;
  plan: Point[] | null;
  seats: Seat[];
  remaining: number;
  total: number;
  status: string;
};
type Operation = "reserve" | "release" | "checkout";
const won = (n: number) => n.toLocaleString("ko-KR") + "원";
const two = (n: number) => String(n).padStart(2, "0");
const states = {
  AVAILABLE: ["", "판매 가능"],
  PICKED: ["✓", "선택한 좌석"],
  HELD: ["●", "다른 고객이 선택 중"],
  SOLD: ["×", "판매 완료"],
} as const;

export default function SeatPicker({
  endsAt,
  queueLimit,
  showId,
  booking,
  seatUrl,
  userId,
}: {
  endsAt: number;
  queueLimit: number;
  showId: string;
  booking: string | null;
  seatUrl: string;
  userId: string;
}) {
  const client = useQueryClient();
  const router = useRouter();
  const path = "/api/showtimes/" + encodeURIComponent(showId);
  const marker = "sf:hold:" + userId + ":" + showId;
  const [picked, setPicked] = useState<string[]>([]);
  const [message, notify] = useState("");
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [scenario, setScenario] = useState("APPROVE");
  const [method, setMethod] = useState<"CARD" | "EASY">("CARD");
  const [now, setNow] = useState(0);
  const [away, setAway] = useState(false);
  const requestKey = useRef<string | null>(null);
  const [connection, setConnection] = useState<
    "connecting" | "live" | "fallback"
  >("connecting");
  const [waiting, setWaiting] = useState(!!queueLimit && !booking);
  const inventory = useQuery({
    enabled: !waiting,
    retry: false,
    queryKey: ["inventory", userId, showId, booking],
    queryFn: async ({ signal, queryKey }) => {
      const cached = client.getQueryData<Snapshot>(queryKey);
      const order = cached?.receipt;
      const before = performance.now();
      const response = await fetch(
        order
          ? "/api/orders/" + encodeURIComponent(order.id)
          : path +
              "/seats" +
              (booking ? "?booking=" + encodeURIComponent(booking) : ""),
        {
          cache: "no-store",
          signal,
        },
      );
      if (!response.ok) {
        if (response.status === 429) setWaiting(true);
        if (response.status === 401)
          void client.invalidateQueries({ queryKey: ["me"] });
        throw Error("좌석을 불러오지 못했습니다.");
      }
      const body = await response.json();
      const data: Snapshot = order
        ? { ...cached, receipt: body.receipt, serverNow: body.serverNow }
        : body;
      const anchor = (performance.now() + before) / 2;
      return { ...data, anchor };
    },
    refetchInterval: (query) => {
      const order = query.state.data?.receipt;
      if (order)
        return ["PENDING", "REFUND_PENDING"].includes(order.status)
          ? 1500
          : order.status === "PAID" &&
              order.items.some((i) => !i.usedAt) &&
              Date.parse(query.state.data!.serverNow) < endsAt
            ? 10000
            : false;
      return connection === "live" && !query.state.error ? false : 3000;
    },
    refetchOnWindowFocus: "always",
    gcTime: 0,
  });
  const { data, refetch } = inventory;
  // Reconcile the summary on exit, not once per seat event.
  useEffect(
    () => () => {
      void client.invalidateQueries({ queryKey: ["event"] });
    },
    [client, showId],
  );
  useEffect(() => {
    if (!data?.remainingMs || waiting) return;
    const timer = setTimeout(
      () => void refetch(),
      Math.max(0, data.anchor + data.remainingMs - performance.now() + 50),
    );
    return () => clearTimeout(timer);
  }, [data?.anchor, data?.remainingMs, waiting, refetch]);
  const watching = !!data && !data.receipt && !waiting;
  useEffect(() => {
    if (!watching) return;
    const key = ["inventory", userId, showId, booking];
    type Cached = Snapshot & { anchor: number };
    setConnection("connecting");
    const socket = io({
      path: "/api/live",
      addTrailingSlash: false,
      transports: ["websocket"],
      auth: { showId },
      timeout: 4000,
    });
    let reconnect = false,
      disposed = false,
      syncing = false,
      high = 0;
    let watchdog: ReturnType<typeof setTimeout> = setTimeout(fallback, 6000);
    function fallback() {
      reconnect = true;
      setConnection("fallback");
    }
    async function refresh() {
      if (syncing || disposed) return;
      syncing = true;
      try {
        const snapshot = await refetch({ cancelRefetch: false });
        // A request started before a gap may still be in flight.
        if (!disposed && snapshot.data && snapshot.data.revision < high)
          await refetch({ cancelRefetch: false });
      } finally {
        syncing = false;
      }
    }
    socket.on("disconnect", fallback);
    socket.on("connect_error", fallback);
    socket.on(
      "head",
      ({ showId: id, revision }: Pick<Delta, "showId" | "revision">) => {
        if (id !== showId) return;
        clearTimeout(watchdog);
        watchdog = setTimeout(fallback, 12000);
        high = Math.max(high, revision);
        const current = client.getQueryData<Cached>(key);
        if (reconnect || !current || current.revision < high) void refresh();
        reconnect = false;
        setConnection("live");
      },
    );
    socket.on("seats", ({ showId: id, revision, changes }: Delta) => {
      const current = client.getQueryData<Cached>(key);
      if (id !== showId || !current || revision <= current.revision) return;
      high = Math.max(high, revision);
      if (client.isMutating({ mutationKey: ["seats", showId] })) {
        if (client.isFetching({ queryKey: key })) void refresh();
        return; // onSettled reloads private state
      }
      if (
        revision !== current.revision + 1 ||
        !changes.length ||
        client.isFetching({ queryKey: key }) ||
        current.hold?.seatIds.some((id) => changes.some((c) => c.id === id))
      ) {
        void refresh();
        return;
      }
      const updates = new Map(changes.map((c) => [c.id, c.status]));
      let remaining = current.remaining;
      const seats = current.seats.map((seat) => {
        const status = updates.get(seat.id);
        if (!status || status === seat.status) return seat;
        remaining +=
          Number(status === "AVAILABLE") - Number(seat.status === "AVAILABLE");
        return { ...seat, status };
      });
      const status =
        current.status === "OPEN" &&
        !remaining &&
        !seats.some((s) => s.status === "HELD")
          ? "SOLD_OUT"
          : current.status;
      client.setQueryData<Cached>(key, {
        ...current,
        revision,
        remaining,
        seats,
        status,
      });
    });
    return () => {
      disposed = true;
      clearTimeout(watchdog);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [watching, client, userId, showId, booking, refetch]);
  useEffect(() => {
    if (!data?.closesAt || data.status !== "OPEN") return;
    const ms = Date.parse(data.closesAt) - Date.parse(data.serverNow);
    if (ms < 0 || ms > 2147483500) return;
    const timer = setTimeout(() => void refetch(), ms + 50);
    return () => clearTimeout(timer);
  }, [data?.closesAt, data?.serverNow, data?.status, refetch]);
  const receipt = data?.receipt;
  const cancellation = useMutation({
    mutationFn: (id: string) => api("orders/" + id + "/cancel", {}),
    onSettled: async () => {
      await refetch();
      void client.invalidateQueries({ queryKey: ["list"] });
    },
  });
  const hold = receipt ? null : data?.hold;
  const seats = data?.seats ?? [];
  const ranges = new Map<string, [number, number]>();
  for (const seat of seats) {
    const [min, max] = ranges.get(seat.grade) ?? [seat.price, seat.price];
    ranges.set(seat.grade, [
      Math.min(min, seat.price),
      Math.max(max, seat.price),
    ]);
  }
  const deadline =
    hold && data
      ? data.anchor + Date.parse(hold.expiresAt) - Date.parse(data.serverNow)
      : 0;
  const seconds = Math.max(
    0,
    Math.ceil((deadline - Math.max(now, data?.anchor ?? 0)) / 1000),
  );
  const selected = seats.filter((s) =>
    hold
      ? hold.seatIds.includes(s.id)
      : picked.includes(s.id) && s.status === "AVAILABLE",
  );
  const total = selected.reduce((sum, s) => sum + s.price, 0);
  const valid = !!hold && seconds > 0 && !away && !inventory.isError;

  function conflict(ids: string[], all: Seat[]) {
    setPicked((prev) => prev.filter((id) => !ids.includes(id)));
    setConflicts(ids);
    requestKey.current = null;
    notify(
      all
        .filter((s) => ids.includes(s.id))
        .map((s) => s.label)
        .join(", ") +
        " 좌석은 다른 고객이 먼저 선택했습니다. 다른 좌석을 골라주세요.",
    );
  }
  const action = useMutation({
    mutationKey: ["seats", showId],
    mutationFn: async (op: Operation) => {
      const url =
        op === "reserve"
          ? path + "/holds"
          : "/api/holds/" + hold!.id + "/" + op;
      const body =
        op === "reserve"
          ? {
              seatIds: picked,
              requestId: (requestKey.current ??= crypto.randomUUID()),
            }
          : op === "checkout"
            ? { method, scenario }
            : {};
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await res.json();
      if (!res.ok) {
        if (result.conflicts) conflict(result.conflicts, seats);
        else notify(result.message || "좌석을 다시 확인하세요.");
        if (res.status === 401)
          void client.invalidateQueries({ queryKey: ["me"] });
        if (res.status === 410) requestKey.current = null;
        return;
      }
      setPicked([]);
      setConflicts([]);
      requestKey.current = null;
      notify("");
      if (op === "release") {
        sessionStorage.removeItem(marker);
        notify("좌석을 다시 선택하세요.");
      }
    },
    onError: () =>
      notify("요청 결과를 확인하고 있습니다. 잠시 후 다시 확인하세요."),
    onSettled: async () => {
      await refetch();

      void client.invalidateQueries({ queryKey: ["list"] });
    },
  });
  useEffect(() => {
    if (!data) return;
    if (data.receipt) {
      if (booking !== data.receipt.holdId)
        router.replace(seatUrl + "&booking=" + data.receipt.holdId);
      notify("");
      sessionStorage.removeItem(marker);
      return;
    }
    if (data.hold) {
      sessionStorage.setItem(marker, data.hold.expiresAt);
      setPicked((prev) => (prev.length ? [] : prev));
      if (booking !== data.hold.id)
        router.replace(seatUrl + "&booking=" + data.hold.id);
    } else {
      const previous = sessionStorage.getItem(marker);
      if (previous) {
        sessionStorage.removeItem(marker);
        notify(
          Date.parse(previous) <= Date.parse(data.serverNow)
            ? "결제 시간이 만료되었습니다. 좌석을 다시 선택하세요."
            : "좌석을 다시 선택하세요.",
        );
      }
      if (booking) router.replace(seatUrl);
    }
  }, [data, marker, booking, router, seatUrl]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [hold?.id, receipt?.id]);
  useEffect(() => {
    if (!data || data.hold || data.receipt || action.isPending) return;
    const taken = data.seats
      .filter((s) => picked.includes(s.id) && s.status !== "AVAILABLE")
      .map((s) => s.id);
    if (taken.length) conflict(taken, data.seats);
  }, [data, picked, action.isPending]);
  useEffect(() => {
    if (!deadline) return;
    const tick = () => setNow(performance.now());
    tick();
    const timer = setInterval(tick, 250);
    const check = setTimeout(
      () => void refetch(),
      Math.max(100, deadline - performance.now() + 50),
    );
    return () => {
      clearInterval(timer);
      clearTimeout(check);
    };
  }, [deadline, refetch]);
  useEffect(() => {
    if (waiting) return;
    const resume = () => {
      setAway(true);
      if (!document.hidden)
        void refetch().finally(() => setAway(document.hidden));
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [refetch, waiting]);
  if (waiting)
    return (
      <WaitingRoom
        showId={showId}
        userId={userId}
        back={seatUrl.split("&step=")[0]!}
        enter={() => {
          setPicked([]);
          setAway(false);
          setWaiting(false);
        }}
      />
    );
  if (inventory.isError)
    return (
      <button className="notice" onClick={() => void refetch()}>
        좌석 상태를 확인할 수 없습니다. 다시 조회
      </button>
    );
  if (!data) return <p>좌석을 불러오는 중…</p>;
  const busy = action.isPending || away || (!hold && data.status !== "OPEN");
  function toggle(id: string) {
    if (picked.length >= 4 && !picked.includes(id)) {
      notify("한 회차에 최대 4석까지 선택할 수 있습니다.");
      return;
    }
    setPicked(
      picked.includes(id) ? picked.filter((s) => s !== id) : [...picked, id],
    );
    requestKey.current = null;
    setConflicts([]);
    notify("");
  }
  if (receipt) {
    const pending = receipt.status === "PENDING";
    const paid = receipt.status === "PAID";
    const refunding = receipt.status === "REFUND_PENDING",
      canceled = receipt.status === "CANCELED";
    const used = receipt.items.filter((i) => i.usedAt).length;
    const checking =
      receipt.checkBy &&
      Date.parse(data.serverNow) >= Date.parse(receipt.checkBy);
    const ended = Date.parse(data.serverNow) >= endsAt;
    return (
      <section className="receipt">
        {paid ? (
          <CheckCircle2 aria-hidden="true" />
        ) : pending ? (
          <Timer aria-hidden="true" />
        ) : null}
        <h2 role="status">
          {refunding
            ? "환불 확인 중"
            : canceled
              ? "예매가 취소되었습니다"
              : used === receipt.items.length
                ? "입장 완료"
                : paid
                  ? ended
                    ? "공연 종료"
                    : "예매가 완료되었습니다"
                  : pending
                    ? checking
                      ? "결제 결과 재확인 중"
                      : "결제 확인 중"
                    : "결제가 승인되지 않았습니다"}
        </h2>
        <p>
          {receipt.provider === "STRIPE" ? "Stripe 테스트 결제" : "모의 결제"} ·{" "}
          {receipt.paymentMethod === "CARD" ? "신용카드" : "간편결제"} ·{" "}
          {!paid && "요청 금액 "}
          {won(receipt.amount)}
          {receipt.resolvedAt && (
            <>
              <br />
              {new Date(receipt.resolvedAt).toLocaleString("ko-KR", {
                timeZone: "Asia/Seoul",
              })}
            </>
          )}
        </p>
        <div className="reference">
          {paid ? "예매" : "주문"} 번호 <strong>{receipt.id}</strong>
        </div>
        {refunding ? (
          <p>환불 결과를 확인하고 있습니다. 확인 전까지 입장이 중지됩니다.</p>
        ) : canceled ? (
          <p>
            {won(receipt.amount)} 전액 환불 완료 · 기존 티켓은 사용할 수
            없습니다.
            {receipt.refundedAt && (
              <>
                <br />
                {new Date(receipt.refundedAt).toLocaleString("ko-KR", {
                  timeZone: "Asia/Seoul",
                })}
              </>
            )}
          </p>
        ) : !paid ? (
          <p>
            {pending
              ? "결과를 자동으로 확인합니다. 화면을 닫아도 예매 내역에서 확인할 수 있습니다."
              : "청구된 금액은 없습니다. 좌석을 다시 선택해 주세요."}
          </p>
        ) : (
          !ended &&
          used < receipt.items.length && (
            <p>입장 시 좌석별 QR 코드를 보여 주세요.</p>
          )
        )}
        {receipt.items.map((item) => {
          const seat = seats.find((s) => s.id === item.showSeatId)!;
          return (
            <div className="pass" key={item.showSeatId}>
              <strong>
                {seat.grade}석 · {seat.label}
              </strong>
              <span>{won(item.price)}</span>
              {paid && !ended && !item.usedAt && item.ticketId && (
                <div className="admissionCode">
                  <QRCodeSVG
                    value={item.ticketId}
                    size={222}
                    level="M"
                    marginSize={4}
                    role="img"
                    aria-label={seat.label + " 입장용 QR 코드"}
                  />
                </div>
              )}
              {item.usedAt && (
                <small>
                  입장 완료 ·{" "}
                  {new Date(item.usedAt).toLocaleString("ko-KR", {
                    timeZone: "Asia/Seoul",
                  })}
                </small>
              )}
              {paid && !item.usedAt && !ended && item.ticketId && (
                <small>티켓 번호 {item.ticketId}</small>
              )}
            </div>
          );
        })}
        {receipt.refundFailed && (
          <p role="alert">환불에 실패해 예매가 유지되었습니다.</p>
        )}
        {cancellation.isError && (
          <p role="alert">{cancellation.error.message}</p>
        )}
        {paid &&
          !used &&
          Date.parse(data.serverNow) < Date.parse(data.startsAt) && (
            <button
              className="cancelOrder"
              disabled={cancellation.isPending}
              onClick={() => {
                if (
                  confirm(
                    receipt.items.length +
                      "매 모두 취소하고 " +
                      won(receipt.amount) +
                      "을 환불할까요?",
                  )
                )
                  cancellation.mutate(receipt.id);
              }}
            >
              {cancellation.isPending ? "취소 처리 중…" : "예매 전체 취소"}
            </button>
          )}
        {refunding ? null : pending ? (
          <button
            className="primary"
            disabled={inventory.isFetching}
            onClick={() => void refetch()}
          >
            결제 상태 다시 확인
          </button>
        ) : !paid ? (
          <Link className="primary" replace href={seatUrl}>
            좌석 다시 선택
          </Link>
        ) : (
          !ended && (
            <Link className="primary" href="/?step=tickets">
              내 티켓 보기
            </Link>
          )
        )}
        <Link className="historyLink" href="/?step=history">
          예매 내역 보기
        </Link>
      </section>
    );
  }
  const summary = (
    <>
      {selected.map((s) => (
        <div className="basketLine" key={s.id}>
          <span>
            {s.grade}석 · {s.label}
          </span>
          <span>
            {won(s.price)}{" "}
            {!hold && data.plan && (
              <button
                disabled={busy}
                aria-label={s.label + " 선택 해제"}
                onClick={() => toggle(s.id)}
              >
                ×
              </button>
            )}
          </span>
        </div>
      ))}
      {selected.length > 0 && (
        <div className="basketLine subtotal">
          <strong>총 결제 금액</strong>
          <strong>{won(total)}</strong>
        </div>
      )}
    </>
  );
  if (hold)
    return (
      <section className="checkout">
        <div className="checkoutTop">
          <h2>예매 및 결제</h2>
          <strong className={seconds <= 30 ? "urgent" : "timer"} role="timer">
            <Timer />
            결제 남은 시간 {two(Math.floor(seconds / 60))}:{two(seconds % 60)}
          </strong>
        </div>
        <div className="checkoutBody">
          <div>
            <div className="basketLine">
              <h3>선택한 좌석 · {selected.length}석</h3>
            </div>
            {summary}
            <button
              className="primary changeSeats"
              disabled={busy || !valid}
              onClick={() => action.mutate("release")}
            >
              좌석 변경
            </button>
          </div>
          <div className="payment">
            <fieldset disabled={busy || !valid}>
              <legend>결제 수단</legend>
              {data.provider === "STRIPE" ? (
                <p>Stripe 테스트 카드 · 승인 시뮬레이션</p>
              ) : (
                <>
                  {" "}
                  <div className="methods">
                    <label>
                      <input
                        type="radio"
                        name="method"
                        checked={method === "CARD"}
                        onChange={() => setMethod("CARD")}
                      />
                      <CreditCard />
                      신용카드
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="method"
                        checked={method === "EASY"}
                        onChange={() => setMethod("EASY")}
                      />
                      <Smartphone />
                      간편결제
                    </label>
                  </div>
                  <label className="mockChoice">
                    모의 결제 결과
                    <select
                      value={scenario}
                      onChange={(e) => setScenario(e.target.value)}
                    >
                      <option value="APPROVE">즉시 승인</option>
                      <option value="DECLINE">승인 거절</option>
                      <option value="DELAY">지연 승인 (10초)</option>
                    </select>
                  </label>
                </>
              )}
            </fieldset>
            <p>테스트 결제이며 실제로 청구되지 않습니다.</p>
            {message && <p role="alert">{message}</p>}
            <button
              className="primary"
              disabled={busy || !valid || booking !== hold.id}
              onClick={() => action.mutate("checkout")}
            >
              {!valid
                ? "예매 정보 확인 중…"
                : action.isPending && action.variables === "checkout"
                  ? "결제 처리 중…"
                  : won(total) + " 결제하기"}
            </button>
          </div>
        </div>
      </section>
    );
  return (
    <section className="seatview" aria-label="좌석 선택">
      <div className="seatingPlan">
        <h3>
          좌석 배치도{" "}
          <span>
            {data.remaining} / {data.total}석 남음
          </span>
        </h3>
        <p className="liveState" role="status" data-sync={connection}>
          {data.status === "CLOSED"
            ? "판매가 중지되었거나 마감되었습니다."
            : data.status === "SOLD_OUT"
              ? "모든 좌석이 판매되었습니다."
              : connection === "fallback"
                ? "실시간 연결이 불안정해 좌석을 주기적으로 확인하고 있습니다."
                : connection === "live"
                  ? "실시간 좌석 현황"
                  : "좌석 현황 연결 중…"}
        </p>
        {data.remainingMs > 0 && (
          <button
            className="leaveSelection"
            onClick={async () => {
              try {
                await api("showtimes/" + showId + "/queue", {
                  action: "leave",
                });
                router.replace(seatUrl.split("&step=")[0]!);
              } catch {
                notify("입장 종료에 실패했습니다. 다시 시도하세요.");
              }
            }}
          >
            좌석 선택 종료
          </button>
        )}
        <div className="stage">STAGE</div>
        {data.plan ? (
          <PlanMap
            plan={data.plan}
            inventory={seats}
            chosen={selected.map((s) =>
              data.plan!.findIndex((p) => p.label === s.label),
            )}
            disabled={busy}
            select={(i) => {
              const seat = seats.find((s) => s.label === data.plan![i]!.label);
              if (seat) toggle(seat.id);
            }}
          />
        ) : (
          <div className="gridmap">
            {seats.map((s) => {
              const state =
                s.status === "AVAILABLE" && picked.includes(s.id)
                  ? "PICKED"
                  : s.status;
              const [icon, text] = states[state];
              const info = [s.label, s.grade + "석", won(s.price), text].join(
                " ",
              );
              return (
                <button
                  key={s.id}
                  data-seat={s.label}
                  aria-label={info}
                  title={info}
                  aria-pressed={state === "PICKED"}
                  disabled={busy || s.status !== "AVAILABLE"}
                  onClick={() => toggle(s.id)}
                  className={[
                    s.grade,
                    state,
                    conflicts.includes(s.id) ? "clash" : "",
                  ].join(" ")}
                >
                  {s.label}
                  {icon && <b>{icon}</b>}
                </button>
              );
            })}
          </div>
        )}
        <div className="legend">
          {[...ranges].map(([grade, [min, max]]) => (
            <span key={grade}>
              <i
                style={
                  data.plan
                    ? {
                        background:
                          grade === "R"
                            ? "#f9dda4"
                            : grade === "S"
                              ? "#bce7dd"
                              : "#c7d8fc",
                      }
                    : undefined
                }
                className={grade === "R" ? "R" : "S"}
              />
              {grade}석 {won(min)}
              {min !== max && " ~ " + won(max)}
            </span>
          ))}
        </div>
        {!data.plan && (
          <div className="symbols">
            {Object.values(states)
              .slice(1)
              .map(([icon, text]) => (
                <span key={text}>
                  {icon} {text}
                </span>
              ))}
          </div>
        )}
      </div>
      <div className="basket">
        <div className="basketLine">
          <strong>선택한 좌석 ({selected.length}/4)</strong>
        </div>
        {summary}
        <p role="status">
          {message || "한 번에 최대 4석까지 선택할 수 있습니다."}
        </p>
        <div className="holdButtons">
          <button
            className="primary"
            disabled={
              busy ||
              !selected.length ||
              selected.length !== picked.length ||
              data.status !== "OPEN"
            }
            onClick={() => action.mutate("reserve")}
          >
            {action.isPending ? "확인 중…" : "선택 완료"}
          </button>
        </div>
      </div>
    </section>
  );
}
