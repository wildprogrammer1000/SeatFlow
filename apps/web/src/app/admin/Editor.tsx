"use client";
import { faceStage, overlaps, turn } from "./seatGeometry";
import { useToast } from "../Toast";
import { useState, useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import type { Point } from "../PlanMap";
import type { Layout, Run } from "./Studio";
const PlanMap = dynamic(() => import("../PlanMap"), { ssr: false });
function issues(plan: Point[]) {
  const labels = new Set(),
    positions = new Set(),
    errors = new Set<string>();
  for (const p of plan) {
    const pos = p.x + ":" + p.y;
    if (labels.has(p.label)) errors.add("번호 중복: " + p.label);
    if (positions.has(pos)) errors.add("위치 겹침: " + p.label);
    if (!p.blocked && !p.price) errors.add("가격 누락: " + p.label);
    labels.add(p.label);
    positions.add(pos);
  }
  if (!plan.some((p) => !p.blocked)) errors.add("판매할 좌석을 추가하세요.");
  return [...errors];
}
export default function Editor({
  layouts,
  run,
}: {
  layouts: Layout[];
  run: Run;
}) {
  const [id, setId] = useState(""),
    [name, setName] = useState(""),
    [plan, setPlan] = useState<Point[]>([]),
    [chosen, setChosen] = useState<number[]>([]),
    [undo, setUndo] = useState<Point[][]>([]);
  const [rows, setRows] = useState(5),
    [cols, setCols] = useState(8),
    [zone, setZone] = useState("A"),
    [grade, setGrade] = useState("R"),
    [price, setPrice] = useState(60000),
    [aisle, setAisle] = useState(0),
    [label, setLabel] = useState("");
  const [direction, setDirection] = useState("front");
  const [angle, setAngle] = useState("0");
  const validAngle =
    direction !== "manual" ||
    (angle !== "" && Number.isInteger(+angle) && Math.abs(+angle) <= 180);
  const toast = useToast();
  const dismissUndo = useRef<(() => void) | null>(null);
  function clearUndoToast() {
    dismissUndo.current?.();
    dismissUndo.current = null;
  }
  useEffect(() => () => dismissUndo.current?.(), []);
  const [preview, setPreview] = useState(false);
  const current = layouts.find((l) => l.id === id);
  const errors = issues(plan);
  const selected = new Set(chosen);
  function load(key: string) {
    clearUndoToast();
    const l = layouts.find((l) => l.id === key);
    setId(key);
    setPlan(l?.plan ?? []);
    setName(l?.venue.name ?? "");
    setUndo([]);
    setChosen([]);
    setPreview(false);
  }
  function commit(next: Point[]) {
    if (next.some((p) => p.x < 0 || p.y < 0 || p.x > 9999 || p.y > 9999)) {
      toast("좌석이 편집 범위를 벗어납니다.", "warning");
      return;
    }
    if (overlaps(next)) {
      toast("좌석이 겹쳐 원래 위치로 되돌렸습니다.", "warning");
      return false;
    }
    clearUndoToast();
    setUndo([...undo.slice(-19), plan]);
    setPlan(next);
    return true;
  }
  function angles(points: Point[]) {
    if (direction === "stage") return faceStage(points);
    return () => (direction === "front" ? 0 : Number(angle));
  }
  function generate() {
    const y = 1 + Math.max(-1, ...plan.map((p) => p.y + 1));
    const points = Array.from({ length: rows * cols }, (_, i) => {
      const row = Math.floor(i / cols),
        col = i % cols;
      return {
        x: col + (aisle ? Math.floor(col / aisle) : 0),
        y: y + row,
        label: zone + "-" + (row + 1) + "-" + (col + 1),
        grade,
        zone,
        price,
        blocked: false,
      };
    });
    const facing = angles([...plan, ...points]);
    if (!commit([...plan, ...points.map((p) => ({ ...p, angle: facing(p) }))]))
      return;
    toast(points.length + "개 좌석이 생성되었습니다.");
    setChosen([]);
  }
  const group = chosen.map((i) => plan[i]!);
  const x = Math.min(...group.map((p) => p.x)),
    y = Math.min(...group.map((p) => p.y)),
    maxY = Math.max(...group.map((p) => p.y));
  const byZone = new Map<string, number[]>();
  plan.forEach((p, i) => {
    if (!byZone.has(p.zone)) byZone.set(p.zone, []);
    byZone.get(p.zone)!.push(i);
  });
  function transform(fn: (p: Point, index: number) => Partial<Point>) {
    let n = 0;
    return commit(
      plan.map((p, i) => (selected.has(i) ? { ...p, ...fn(p, n++) } : p)),
    );
  }
  function save(publish: boolean) {
    clearUndoToast();
    run(
      {
        action: "layout",
        name,
        plan,
        publish,
        venueId: current?.venueId,
        id: current?.publishedAt ? undefined : current?.id,
      },
      (result) => {
        setId(result.id);
        setUndo([]);
        setChosen([]);
      },
    );
  }
  const numeric = (
    title: string,
    value: number,
    set: (n: number) => void,
    min: number,
    max: number,
  ) => (
    <label>
      {title}
      <input
        type="number"
        value={value || ""}
        min={min}
        max={max}
        onChange={(e) =>
          set(Math.max(0, Math.min(max, Math.floor(Number(e.target.value)))))
        }
      />
    </label>
  );
  return (
    <div className="editor">
      <div className="sheet">
        <h2>공연장과 버전</h2>
        <label>
          좌석도 불러오기
          <select value={id} onChange={(e) => load(e.target.value)}>
            <option value="">새 공연장</option>
            {layouts
              .filter((l) => l.editable)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.venue.name} · v{l.version}{" "}
                  {l.publishedAt ? "게시" : "초안"}
                </option>
              ))}
          </select>
        </label>
        <label>
          공연장 이름
          <input
            maxLength={60}
            disabled={!!current}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {current?.publishedAt && (
          <p>게시본을 편집하면 새 버전으로 저장됩니다.</p>
        )}
        <h3>구역 일괄 생성</h3>
        <div className="pair">
          <label>
            구역명
            <input
              value={zone}
              maxLength={16}
              onChange={(e) => setZone(e.target.value.trim())}
            />
          </label>
          {numeric("통로 간격 (열)", aisle, setAisle, 0, 100)}
        </div>
        <div className="pair">
          {numeric("행", rows, setRows, 1, 100)}
          {numeric("열", cols, setCols, 1, 100)}
        </div>
        <div className="pair">
          <label>
            등급
            <input
              value={grade}
              maxLength={12}
              onChange={(e) => setGrade(e.target.value.trim())}
            />
          </label>
          {numeric("가격 (원)", price, setPrice, 0, 100000000)}
        </div>
        <fieldset disabled={preview} className="facing">
          <legend>좌석 방향</legend>
          <select
            aria-label="좌석 방향"
            value={direction}
            onChange={(e) => setDirection(e.target.value)}
          >
            <option value="front">정면 · 0°</option>
            <option value="stage">무대 중앙을 향해</option>
            <option value="manual">각도 직접 입력</option>
          </select>
          {direction === "manual" && (
            <label>
              각도 (°) · −180 ~ 180
              <input
                type="number"
                min="-180"
                max="180"
                step="1"
                value={angle}
                onChange={(e) => setAngle(e.target.value)}
              />
            </label>
          )}
          <p>새 좌석에 적용됩니다. 양수는 시계 방향입니다.</p>
          <button
            disabled={!group.length || !validAngle}
            onClick={() => {
              const facing = angles(plan);
              transform((p) => ({ angle: facing(p) }));
            }}
          >
            선택 좌석에 방향 적용
          </button>
        </fieldset>
        <button
          className="solid createBlock"
          disabled={
            preview ||
            !validAngle ||
            !zone ||
            !grade ||
            !rows ||
            !cols ||
            plan.length + rows * cols > 10000
          }
          onClick={generate}
        >
          ＋ {rows * cols}석 생성
        </button>
        <h3>선택 편집 · {chosen.length}석</h3>
        <div className="line">
          <button onClick={() => setChosen(plan.map((_, i) => i))}>
            전체 선택
          </button>
          <button onClick={() => setChosen([])}>선택 해제</button>
        </div>
        <fieldset disabled={!group.length || preview} className="line">
          {(
            [
              [-1, 0, "←"],
              [0, -1, "↑"],
              [0, 1, "↓"],
              [1, 0, "→"],
            ] as const
          ).map(([dx, dy, title]) => (
            <button
              key={title}
              onClick={() => transform((p) => ({ x: p.x + dx, y: p.y + dy }))}
            >
              {title}
            </button>
          ))}
          <button
            onClick={() =>
              transform((p) => ({
                x: x + maxY - p.y,
                y: y + p.x - x,
                angle: turn((p.angle ?? 0) + 90),
              }))
            }
          >
            90° 회전
          </button>
          <button onClick={() => transform((_, i) => ({ x: x + i, y }))}>
            가로 정렬
          </button>
          <button onClick={() => transform((_, i) => ({ x, y: y + i }))}>
            세로 정렬
          </button>
          <button
            disabled={!grade}
            onClick={() => {
              transform(() => ({ grade, price }));
              toast(chosen.length + "개 좌석에 등급과 가격을 적용했습니다.");
            }}
          >
            등급·가격 적용
          </button>
          <button onClick={() => transform((p) => ({ blocked: !p.blocked }))}>
            판매 제외/복원
          </button>
          <button
            onClick={() => {
              commit(plan.filter((_, i) => !selected.has(i)));
              dismissUndo.current = toast(
                chosen.length + "개 좌석이 삭제되었습니다.",
                "info",
                {
                  label: "실행 취소",
                  run: () => {
                    setPlan(plan);
                    setUndo(undo);
                    setChosen(chosen);
                    dismissUndo.current = null;
                  },
                },
              );
              setChosen([]);
            }}
          >
            선택 삭제
          </button>
          {chosen.length === 1 && (
            <>
              <input
                aria-label="새 좌석 번호"
                placeholder={group[0]?.label}
                value={label}
                maxLength={32}
                onChange={(e) => setLabel(e.target.value.trim())}
              />
              <button
                disabled={!label}
                onClick={() => {
                  transform(() => ({ label }));
                  setLabel("");
                }}
              >
                번호 변경
              </button>
            </>
          )}
        </fieldset>
      </div>
      <div className="sheet preview">
        <div className="line">
          <h2>{plan.length} / 10,000석</h2>
          <button
            disabled={!undo.length}
            onClick={() => {
              clearUndoToast();
              setPlan(undo.at(-1)!);
              setUndo(undo.slice(0, -1));
              setChosen([]);
            }}
          >
            실행 취소
          </button>
          <button
            aria-pressed={preview}
            onClick={() => {
              setPreview(!preview);
              setChosen([]);
            }}
          >
            {preview ? "편집으로" : "관객 미리보기"}
          </button>
        </div>
        {!preview && plan.length > 0 && (
          <div className="zoneBar" role="group" aria-label="구역별 일괄 선택">
            <strong>구역 선택</strong>
            {Array.from(byZone, ([name, indices]) => {
              const all = indices.every((i) => selected.has(i));
              return (
                <button
                  key={name}
                  aria-pressed={all}
                  onClick={() => {
                    if (all)
                      setChosen(chosen.filter((i) => plan[i]!.zone !== name));
                    else setChosen([...new Set([...chosen, ...indices])]);
                  }}
                >
                  {name}구역 · {indices.length}석
                </button>
              );
            })}
            <span aria-live="polite">{chosen.length}석 선택</span>
          </div>
        )}
        <div className="stageBar">STAGE</div>
        {plan.length ? (
          <PlanMap
            key={id + ":" + plan.length + ":" + preview}
            plan={plan}
            chosen={chosen}
            edit={
              preview
                ? undefined
                : {
                    selectMany: setChosen,
                    move: (dx, dy) =>
                      transform((p) => ({ x: p.x + dx, y: p.y + dy })),
                  }
            }
            select={(i) =>
              setChosen(
                selected.has(i)
                  ? chosen.filter((j) => j !== i)
                  : [...chosen, i],
              )
            }
            inventory={
              preview
                ? plan.map((p) => ({ ...p, id: p.label, status: "AVAILABLE" }))
                : undefined
            }
          />
        ) : (
          <div className="blank">
            구역과 행·열을 설정하고 좌석을 생성하세요.
          </div>
        )}
        {errors.length > 0 && (
          <p role="alert">
            {errors.slice(0, 3).join(" · ")}{" "}
            {errors.length > 3 ? "외 " + (errors.length - 3) + "건" : ""}
          </p>
        )}
        <div className="line">
          <button
            disabled={!name.trim() || !plan.length}
            onClick={() => save(false)}
          >
            초안 저장
          </button>
          <button
            className="solid"
            disabled={!name.trim() || !!errors.length}
            onClick={() => save(true)}
          >
            좌석도 게시
          </button>
        </div>
      </div>
    </div>
  );
}
