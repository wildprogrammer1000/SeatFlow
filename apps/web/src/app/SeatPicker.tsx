"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { Timer, CheckCircle2, CreditCard, Smartphone } from "lucide-react";

type Seat = {
  id: string;
  label: string;
  grade: string;
  price: number;
  status: "AVAILABLE" | "HELD" | "SOLD";
};
type Hold = { id: string; expiresAt: string; seatIds: string[] };
type Snapshot = {
  serverNow: string;
  hold: Hold | null;
  receipt: {
    id: string;
    paymentMethod: string;
    amount: number;
    items: { showSeatId: string; ticketId: string; price: number }[];
  } | null;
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
  showId,
  booking,
  seatUrl,
  remaining,
  userId,
}: {
  showId: string;
  booking: string | null;
  seatUrl: string;
  remaining: number;
  userId: string;
}) {
  const client = useQueryClient();
  const router = useRouter();
  const path = "/api/showtimes/" + encodeURIComponent(showId);
  const marker = "sf:hold:" + userId + ":" + showId;
  const [picked, setPicked] = useState<string[]>([]);
  const [message, notify] = useState("");
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [method, setMethod] = useState<"CARD" | "EASY">("CARD");
  const [now, setNow] = useState(0);
  const [away, setAway] = useState(false);
  const requestKey = useRef<string | null>(null);
  const inventory = useQuery({
    queryKey: ["inventory", userId, showId, booking],
    queryFn: async ({ signal }) => {
      const before = performance.now();
      const response = await fetch(
        path +
          "/seats" +
          (booking ? "?booking=" + encodeURIComponent(booking) : ""),
        {
          cache: "no-store",
          signal,
        },
      );
      if (!response.ok) {
        if (response.status === 401)
          void client.invalidateQueries({ queryKey: ["me"] });
        throw Error("좌석을 불러오지 못했습니다.");
      }
      const data: Snapshot = await response.json();
      const anchor = (performance.now() + before) / 2;
      return { ...data, anchor };
    },
    refetchInterval: (query) => (query.state.data?.receipt ? false : 3000),
    refetchOnWindowFocus: "always",
    gcTime: 0,
  });
  const { data, refetch } = inventory;
  useEffect(() => {
    if (data && remaining !== data.remaining)
      void client.invalidateQueries({ queryKey: ["event"] });
  }, [client, remaining, data?.remaining]);
  const receipt = data?.receipt;
  const hold = receipt ? null : data?.hold;
  const seats = data?.seats ?? [];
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
            ? { method }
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
    if (!data || data.hold) return;
    const taken = data.seats
      .filter((s) => picked.includes(s.id) && s.status !== "AVAILABLE")
      .map((s) => s.id);
    if (taken.length) conflict(taken, data.seats);
  }, [data, picked]);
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
  }, [refetch]);
  if (inventory.isError)
    return (
      <button className="notice" onClick={() => void refetch()}>
        좌석 상태를 확인할 수 없습니다. 다시 조회
      </button>
    );
  if (!data) return <p>좌석을 불러오는 중…</p>;
  const busy = action.isPending || away;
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
  if (receipt)
    return (
      <section className="receipt">
        <CheckCircle2 aria-hidden="true" />
        <h2>예매가 완료되었습니다</h2>
        <p>
          모의 결제 ·{" "}
          {receipt.paymentMethod === "CARD" ? "신용카드" : "간편결제"} ·{" "}
          {won(receipt.amount)}
        </p>
        <div className="reference">
          예매 번호 <strong>{receipt.id}</strong>
        </div>
        <p>입장 시 좌석별 QR 코드를 보여 주세요.</p>
        {receipt.items.map((item) => {
          const seat = seats.find((s) => s.id === item.showSeatId)!;
          return (
            <div className="pass" key={item.ticketId}>
              <strong>
                {seat.grade}석 · {seat.label}
              </strong>
              <span>{won(item.price)}</span>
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
              <small>티켓 번호 {item.ticketId}</small>
            </div>
          );
        })}
        <Link className="primary" href="/?step=tickets">
          내 티켓 보기
        </Link>
      </section>
    );
  const summary = (
    <>
      {selected.map((s) => (
        <div className="basketLine" key={s.id}>
          <span>
            {s.grade}석 · {s.label}
          </span>
          <span>{won(s.price)}</span>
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
            </fieldset>
            <p>모의 결제이며 실제로 청구되지 않습니다.</p>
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
        <div className="stage">STAGE</div>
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
        <div className="legend">
          {[...new Map(seats.map((s) => [s.grade, s.price]))].map(
            ([grade, price]) => (
              <span key={grade}>
                <i className={grade} />
                {grade}석 {won(price)}
              </span>
            ),
          )}
        </div>
        <div className="symbols">
          {Object.values(states)
            .slice(1)
            .map(([icon, text]) => (
              <span key={text}>
                {icon} {text}
              </span>
            ))}
        </div>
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
