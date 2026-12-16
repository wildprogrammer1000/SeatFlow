"use client";
import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Camera, ScanLine, CheckCircle2, CircleAlert } from "lucide-react";
import { api } from "./accountApi";

type Show = {
  id: string;
  startsAt: string;
  performance: { title: string; minutes: number };
  layout: { venue: { name: string } };
};

function Scanner({
  onCode,
  onError,
}: {
  onCode: (code: string) => void;
  onError: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const callbacks = useRef({ onCode, onError });
  callbacks.current = { onCode, onError };
  useEffect(() => {
    let stopped = false,
      stream: MediaStream | undefined,
      timer: number;
    async function start() {
      const { default: decode } = await import("jsqr");
      if (stopped) return;
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      if (stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const view = video.current!;
      view.srcObject = stream;
      await view.play();
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      function read() {
        if (stopped) return;
        if (view.readyState >= 2 && view.videoWidth) {
          canvas.width = Math.min(view.videoWidth, 720);
          canvas.height = Math.round(
            (canvas.width * view.videoHeight) / view.videoWidth,
          );
          const { width, height } = canvas;
          context.drawImage(view, 0, 0, width, height);
          const code = decode(
            context.getImageData(0, 0, width, height).data,
            width,
            height,
          );
          if (code?.data) {
            callbacks.current.onCode(code.data);
            return;
          }
        }
        timer = window.setTimeout(read, 180);
      }
      read();
    }
    start().catch(() => {
      if (!stopped) callbacks.current.onError();
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return <video ref={video} muted playsInline aria-label="입장 QR 카메라" />;
}

export default function Gate() {
  const shows = useQuery({
    queryKey: ["assigned"],
    queryFn: () => api<Show[]>("staff/showtimes"),
    gcTime: 0,
  });
  const [show, setShow] = useState(""),
    [camera, setCamera] = useState(false),
    [error, setError] = useState(false),
    [code, setCode] = useState("");
  const check = useMutation({
    mutationFn: (ticketId: string) =>
      api<{ label: string; usedAt: string }>(
        "staff/showtimes/" + encodeURIComponent(show) + "/admit",
        { ticketId },
      ),
  });
  function submit(value: string) {
    setCamera(false);
    setCode("");
    setError(false);
    if (show && !check.isPending) check.mutate(value.trim());
  }
  return (
    <section className="gate">
      <h1>입장 관리</h1>
      <p>
        배정된 회차를 선택한 뒤 관객의 QR 코드를 스캔하세요. 유효한 티켓은 즉시
        입장 처리됩니다.
      </p>
      {shows.isPending ? (
        <p>회차 조회 중…</p>
      ) : shows.isError ? (
        <button onClick={() => shows.refetch()}>회차 다시 조회</button>
      ) : (
        <label>
          담당 회차
          <select
            value={show}
            disabled={check.isPending}
            onChange={(e) => {
              setShow(e.target.value);
              check.reset();
              setCamera(false);
              setCode("");
              setError(false);
            }}
          >
            <option value="">
              {shows.data.length ? "회차 선택" : "배정된 회차가 없습니다"}
            </option>
            {shows.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.performance.title} ·{" "}
                {new Date(s.startsAt).toLocaleString("ko-KR", {
                  timeZone: "Asia/Seoul",
                  dateStyle: "short",
                  timeStyle: "short",
                })}{" "}
                · {s.layout.venue.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {show && (
        <>
          {check.isSuccess && (
            <div role="status">
              <CheckCircle2 />
              입장 완료 · {check.data.label} ·{" "}
              {new Date(check.data.usedAt).toLocaleTimeString("ko-KR", {
                timeZone: "Asia/Seoul",
              })}
            </div>
          )}
          {check.isError && (
            <div role="alert">
              <CircleAlert />
              {check.error.message}
            </div>
          )}
          {camera && (
            <Scanner
              key={show}
              onCode={submit}
              onError={() => {
                setCamera(false);
                setError(true);
              }}
            />
          )}
          {error && (
            <p role="alert">
              카메라를 사용할 수 없습니다. 권한을 확인하거나 티켓 번호를
              입력하세요.
            </p>
          )}
          <button
            className="primary"
            disabled={check.isPending}
            onClick={() => {
              check.reset();
              setCamera(!camera);
              setError(false);
            }}
          >
            <Camera />
            {camera ? "스캔 중지" : "QR 스캔 시작"}
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit(code);
            }}
          >
            <label>
              티켓 번호
              <input
                value={code}
                disabled={check.isPending}
                autoComplete="off"
                onChange={(e) => {
                  setCode(e.target.value);
                  check.reset();
                }}
                placeholder="QR 아래 번호 입력"
                required
              />
            </label>
            <button disabled={!code.trim() || check.isPending}>
              <ScanLine />
              {check.isPending ? "확인 중…" : "번호로 입장 처리"}
            </button>
          </form>
        </>
      )}
    </section>
  );
}
