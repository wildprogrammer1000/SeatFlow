"use client";
import { useEffect, useState, useRef, useMemo } from "react";
import { Stage, Layer, Shape } from "react-konva";
import "./plan.css";

export type Point = {
  x: number;
  y: number;
  angle?: number;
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
type Gesture = {
  mode: "pan" | "box" | "move";
  start: XY;
  additive: boolean;
  dragged: boolean;
  button: number;
};
type Overlay = { mode: "box" | "move"; start: XY; end: XY };
const origin = { x: 0, y: 0, zoom: 1 };
export default function PlanMap({
  plan,
  chosen,
  select,
  inventory,
  edit,
  disabled = false,
}: {
  plan: Point[];
  chosen: number[];
  select: (i: number) => void;
  inventory?: Availability[];
  edit?: {
    selectMany: (indices: number[]) => void;
    move: (dx: number, dy: number) => void;
  };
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
    gesture = useRef<Gesture | null>(null);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  // Freeze the editor framing across moves, especially when moving an entire block.
  const [frame, setFrame] = useState(plan);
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
  const bounds = edit ? frame.filter((p) => !zone || p.zone === zone) : points;
  const xs = bounds.map((p) => p.x),
    ys = bounds.map((p) => p.y);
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
  const hit = ({ x, y }: XY) => {
    const col = Math.floor((x - ox) / unit),
      row = Math.floor((y - oy) / unit);
    return points.find((p) => p.x === col && p.y === row);
  };
  const delta = (start: XY, end: XY) => ({
    x: Math.round((end.x - start.x) / unit),
    y: Math.round((end.y - start.y) / unit),
  });
  const shift =
    overlay?.mode === "move" ? delta(overlay.start, overlay.end) : null;
  const local = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const cancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(e.pointerId)) return;
    gesture.current = null;
    setOverlay(null);
  };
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
            setFrame(plan);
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
        <button
          onClick={() => {
            setView(origin);
            setFrame(plan);
          }}
        >
          원위치
        </button>
        <button aria-expanded={list} onClick={() => setList(!list)}>
          좌석 목록
        </button>
      </div>
      <div
        ref={host}
        className={
          "mapSurface" +
          (edit ? " editing" : "") +
          (overlay?.mode === "move" ? " moving" : "")
        }
        aria-hidden="true"
        onContextMenu={(e) => {
          if (edit) e.preventDefault();
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 && !(edit && e.button === 2)) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const start = local(e);
          pointers.current.set(e.pointerId, start);
          if (pointers.current.size > 1) {
            gesture.current = null;
            setOverlay(null);
            return;
          }
          const seat = hit(start);
          gesture.current = {
            mode:
              !edit || e.button === 2
                ? "pan"
                : seat && selected.has(seat.i)
                  ? "move"
                  : "box",
            start,
            button: e.button,
            dragged: false,
            additive: e.shiftKey || e.metaKey || e.ctrlKey,
          };
        }}
        onPointerMove={(e) => {
          const prev = pointers.current.get(e.pointerId);
          if (!prev) return;
          const end = local(e),
            d = distance(),
            g = gesture.current;
          const dx = end.x - prev.x,
            dy = end.y - prev.y;
          if (
            g &&
            !g.dragged &&
            Math.hypot(end.x - g.start.x, end.y - g.start.y) < 5
          )
            return;
          pointers.current.set(e.pointerId, end);
          const [a, b] = [...pointers.current.values()];
          if (d && a && b) {
            zoom(
              distance() / d,
              (a.x + b.x - dx) / 2,
              (a.y + b.y - dy) / 2,
              dx / 2,
              dy / 2,
            );
          } else if (g) {
            g.dragged = true;
            if (g.mode === "pan") zoom(1, 0, 0, dx, dy);
            else setOverlay({ mode: g.mode, start: g.start, end });
          }
        }}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onPointerUp={(e) => {
          const g = gesture.current;
          cancel(e);
          if (!g || disabled || g.button !== 0) return;
          const end = local(e);
          if (!g.dragged) {
            const p = hit(end);
            if (p && !unavailable(p)) select(p.i);
            else if (!p && !g.additive) edit?.selectMany([]);
          } else if (edit && g.mode === "move") {
            const { x, y } = delta(g.start, end);
            if (x || y) edit.move(x, y);
          } else if (edit && g.mode === "box") {
            const minX = Math.floor((Math.min(g.start.x, end.x) - ox) / unit);
            const maxX = Math.floor((Math.max(g.start.x, end.x) - ox) / unit);
            const minY = Math.floor((Math.min(g.start.y, end.y) - oy) / unit);
            const maxY = Math.floor((Math.max(g.start.y, end.y) - oy) / unit);
            const indices = points
              .filter(
                (p) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY,
              )
              .map((p) => p.i);
            edit.selectMany(
              g.additive ? [...new Set([...chosen, ...indices])] : indices,
            );
          }
        }}
      >
        <Stage width={width} height={height} listening={false}>
          <Layer listening={false}>
            <Shape
              sceneFunc={(ctx) => {
                for (const p of points) {
                  const moving = shift && selected.has(p.i);
                  const x = ox + (p.x + (moving ? shift.x : 0)) * unit,
                    y = oy + (p.y + (moving ? shift.y : 0)) * unit;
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
                  if (unit < 10) {
                    ctx.fillRect(
                      x + unit * 0.06,
                      y + unit * 0.06,
                      unit * 0.88,
                      unit * 0.88,
                    );
                    continue;
                  }
                  // Rotate the chair, not its label. Keep the corners inside one cell.
                  const angle = ((p.angle ?? 0) * Math.PI) / 180;
                  const side =
                    (unit * 0.9) /
                    (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)));
                  ctx.save();
                  ctx.translate(x + unit / 2, y + unit / 2);
                  ctx.rotate(angle);
                  ctx.fillRect(-side / 2, -side / 2, side, side);
                  ctx.fillStyle = on ? "#93efcf" : off ? "#9babab" : "#345851";
                  ctx.fillRect(
                    -side * 0.36,
                    side * 0.32,
                    side * 0.72,
                    side * 0.09,
                  );
                  ctx.restore();
                  if (unit >= 17) {
                    ctx.fillStyle = on ? "white" : "#153638";
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    const label = (on ? "✓" : off ? "×" : "") + p.label;
                    ctx.font =
                      "600 " +
                      Math.min(15, side * 0.34, (side * 1.45) / label.length) +
                      "px sans-serif";
                    ctx.fillText(label, x + unit / 2, y + unit / 2);
                  }
                }
                if (shift) {
                  // Check the full layout, including zones hidden by the filter.
                  const fixed = new Set<string>();
                  plan.forEach((p, i) => {
                    if (!selected.has(i)) fixed.add(p.x + ":" + p.y);
                  });
                  ctx.strokeStyle = "#c33131";
                  ctx.lineWidth = Math.min(3, unit / 4);
                  for (const p of points) {
                    if (!selected.has(p.i)) continue;
                    const x = p.x + shift.x,
                      y = p.y + shift.y;
                    if (fixed.has(x + ":" + y))
                      ctx.strokeRect(ox + x * unit, oy + y * unit, unit, unit);
                  }
                }
                if (overlay?.mode === "box") {
                  const { start, end } = overlay;
                  ctx.fillStyle = "rgba(0,117,97,0.12)";
                  ctx.fillRect(
                    start.x,
                    start.y,
                    end.x - start.x,
                    end.y - start.y,
                  );
                  ctx.strokeStyle = "#007561";
                  ctx.lineWidth = 1.5;
                  ctx.strokeRect(
                    start.x,
                    start.y,
                    end.x - start.x,
                    end.y - start.y,
                  );
                }
              }}
            />
          </Layer>
        </Stage>
      </div>
      <p className="mapHint">
        {edit
          ? "왼쪽 드래그로 범위 선택 · 선택 좌석 드래그로 이동 · 오른쪽 드래그로 화면 이동 · Shift로 추가 선택"
          : "드래그로 이동 · 두 손가락으로 확대 · ✓ 선택 · × 선택 불가"}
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
                {edit && " · " + (p.angle ?? 0) + "°"}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
