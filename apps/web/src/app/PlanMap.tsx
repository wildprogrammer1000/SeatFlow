"use client";
import { useEffect, useState, useRef, useMemo } from "react";
import { Stage, Layer, Shape } from "react-konva";
import "./plan.css";

export type Point = {
  x: number;
  y: number;
  zone: string;
  grade: string;
  price: number;
  label: string;
  blocked: boolean;
};
type Availability = {
  id: string;
  label: string;
  price: number;
  status: string;
};
type XY = { x: number; y: number };
const origin = { x: 0, y: 0, zoom: 1 };
export default function PlanMap({
  plan,
  chosen,
  select,
  inventory,
  disabled = false,
}: {
  plan: Point[];
  chosen: number[];
  select: (i: number) => void;
  inventory?: Availability[];
  disabled?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600),
    height = 380;
  const [view, setView] = useState(origin),
    [zone, setZone] = useState(""),
    [page, setPage] = useState(0);
  const [list, setList] = useState(false);
  const pointers = useRef(new Map<number, XY>()),
    start = useRef<XY | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry!.contentRect.width),
    );
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);
  const zones = useMemo(
    () => Array.from(new Set(plan.map((p) => p.zone))),
    [plan],
  );
  const seats = useMemo(
    () => new Map(inventory?.map((s) => [s.label, s])),
    [inventory],
  );
  const points = useMemo(
    () =>
      plan.map((p, i) => ({ ...p, i })).filter((p) => !zone || p.zone === zone),
    [plan, zone],
  );
  const selected = new Set(chosen);
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const left = Math.min(...xs),
    top = Math.min(...ys),
    cols = Math.max(...xs) - left + 1,
    rows = Math.max(...ys) - top + 1;
  const unit =
    Math.min(62, (width - 12) / cols, (height - 12) / rows) * view.zoom;
  const ox = (width - cols * unit) / 2 + view.x - left * unit,
    oy = (height - rows * unit) / 2 + view.y - top * unit;
  const zoom = (
    ratio: number,
    x = width / 2,
    y = height / 2,
    dx = 0,
    dy = 0,
  ) => {
    setView((v) => {
      const z = Math.min(128, Math.max(0.5, v.zoom * ratio));
      return {
        zoom: z,
        x: x - width / 2 + ((v.x - x + width / 2) * z) / v.zoom + dx,
        y: y - height / 2 + ((v.y - y + height / 2) * z) / v.zoom + dy,
      };
    });
  };
  const unavailable = (p: Point) =>
    !!inventory && (p.blocked || seats.get(p.label)?.status !== "AVAILABLE");
  const state = (p: Point, i: number) =>
    selected.has(i)
      ? "선택됨"
      : p.blocked
        ? "판매 제외"
        : seats.get(p.label)?.status === "SOLD"
          ? "판매 완료"
          : unavailable(p)
            ? "선택 불가"
            : "선택 가능";
  const distance = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  return (
    <div className="planMap">
      <div className="planTools">
        <select
          aria-label="구역"
          value={zone}
          onChange={(e) => {
            setZone(e.target.value);
            setView(origin);
            setPage(0);
          }}
        >
          <option value="">전체 구역</option>
          {zones.map((z) => (
            <option key={z}>{z}</option>
          ))}
        </select>
        <button onClick={() => zoom(1.4)} aria-label="확대">
          ＋
        </button>
        <button onClick={() => zoom(1 / 1.4)} aria-label="축소">
          −
        </button>
        <button onClick={() => setView(origin)}>원위치</button>
        <button aria-expanded={list} onClick={() => setList(!list)}>
          좌석 목록
        </button>
      </div>
      <div
        ref={host}
        className="mapSurface"
        aria-hidden="true"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const pt = { x: e.clientX, y: e.clientY };
          pointers.current.set(e.pointerId, pt);
          start.current = pointers.current.size === 1 ? pt : null;
        }}
        onPointerMove={(e) => {
          const prev = pointers.current.get(e.pointerId);
          if (!prev) return;
          const d = distance(),
            dx = e.clientX - prev.x,
            dy = e.clientY - prev.y;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (
            start.current &&
            Math.hypot(
              e.clientX - start.current.x,
              e.clientY - start.current.y,
            ) < 5
          )
            return;
          start.current = null;
          const rect = e.currentTarget.getBoundingClientRect();
          const [a, b] = [...pointers.current.values()];
          if (d && a && b)
            zoom(
              distance() / d,
              (a.x + b.x - dx) / 2 - rect.left,
              (a.y + b.y - dy) / 2 - rect.top,
              dx / 2,
              dy / 2,
            );
          else zoom(1, 0, 0, dx, dy);
        }}
        onPointerCancel={(e) => {
          start.current = null;
          pointers.current.delete(e.pointerId);
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          if (!start.current || disabled) return;
          start.current = null;
          const rect = e.currentTarget.getBoundingClientRect();
          const x = Math.floor((e.clientX - rect.left - ox) / unit),
            y = Math.floor((e.clientY - rect.top - oy) / unit);
          const p = points.find((p) => p.x === x && p.y === y);
          if (p && !unavailable(p)) select(p.i);
        }}
      >
        <Stage width={width} height={height} listening={false}>
          <Layer listening={false}>
            <Shape
              sceneFunc={(ctx) => {
                for (const p of points) {
                  const x = ox + p.x * unit,
                    y = oy + p.y * unit;
                  if (x + unit < 0 || y + unit < 0 || x > width || y > height)
                    continue;
                  const on = selected.has(p.i),
                    off = unavailable(p) || p.blocked;
                  ctx.fillStyle = on
                    ? "#007561"
                    : off
                      ? "#d8dfe0"
                      : p.grade === "R"
                        ? "#f9dda4"
                        : p.grade === "S"
                          ? "#bce7dd"
                          : "#c7d8fc";
                  ctx.fillRect(
                    x + unit * 0.06,
                    y + unit * 0.06,
                    unit * 0.88,
                    unit * 0.88,
                  );
                  if (unit >= 17) {
                    ctx.fillStyle = on ? "white" : "#153638";
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    const label = (on ? "✓" : off ? "×" : "") + p.label;
                    ctx.font =
                      "600 " +
                      Math.min(15, unit * 0.32, (unit * 1.3) / label.length) +
                      "px sans-serif";
                    ctx.fillText(label, x + unit / 2, y + unit / 2);
                  }
                }
              }}
            />
          </Layer>
        </Stage>
      </div>
      <p className="mapHint">
        드래그로 이동 · 두 손가락으로 확대 · ✓ 선택 · × 선택 불가
      </p>
      {list && (
        <section aria-label="구역별 좌석 목록">
          <div className="planTools">
            <button disabled={!page} onClick={() => setPage(page - 1)}>
              이전
            </button>
            <span aria-live="polite">
              {page + 1} / {Math.ceil(points.length / 50)}
            </span>
            <button
              disabled={(page + 1) * 50 >= points.length}
              onClick={() => setPage(page + 1)}
            >
              다음
            </button>
          </div>
          <div className="pointList">
            {points.slice(page * 50, page * 50 + 50).map((p) => (
              <button
                key={p.i}
                aria-pressed={selected.has(p.i)}
                disabled={disabled || unavailable(p)}
                onClick={() => select(p.i)}
              >
                {p.zone} · {p.label} · {p.grade}석 ·{" "}
                {(seats.get(p.label)?.price ?? p.price).toLocaleString()}원 ·{" "}
                {state(p, p.i)}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
