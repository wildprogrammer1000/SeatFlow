"use client";
import BrandIcon from "../BrandIcon";
import Link from "next/link";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  Database,
  MapPin,
  CalendarDays,
  Check,
  Music2,
} from "lucide-react";
import { journeys, operations, seatState, type Step } from "./model";
import "./journey.css";

const labels = {
  available: "판매 가능",
  candidate: "선택 후보",
  held: "내 선점",
  other: "타인 선점",
  sold: "판매 완료",
};
function MapView({ step }: { step: Step }) {
  return (
    <div className="map">
      <div className="stage">STAGE</div>
      <div className="chairs">
        {Array.from({ length: 40 }, (_, i) => {
          const id = "ABCDE"[Math.floor(i / 8)]! + ((i % 8) + 1);
          const state = seatState(step, id);
          return (
            <span
              key={id}
              className={state}
              aria-label={id + " " + labels[state]}
            >
              {id}
            </span>
          );
        })}
      </div>
      <div className="legend">
        {Object.entries(labels).map(([k, v]) => (
          <span key={k}>
            <i className={k} />
            {v}
          </span>
        ))}
      </div>
    </div>
  );
}
function Preview({ step: s }: { step: Step }) {
  return (
    <article className="preview">
      <div className="show">
        <div className="art">
          <Music2 size={35} />
        </div>
        <div>
          <small>LIVE JAZZ &nbsp; / &nbsp; TEST-01</small>
          <h2>한밤의 재즈 클럽</h2>
          <div className="meta">
            <span>
              <CalendarDays />
              2026. 12. 26 &nbsp; 19:00
            </span>
            <span>
              <MapPin />
              서울 루프홀
            </span>
          </div>
        </div>
      </div>
      {s.screen === "공연 목록" || s.screen === "상세 · 회차" ? (
        <div className="poster">
          <small>SEOUL &nbsp; • &nbsp; WINTER SESSION</small>
          <strong>
            Midnight
            <br />
            Jazz Club
          </strong>
          <span>12.26 &nbsp; SAT &nbsp; / &nbsp; 7 PM</span>
        </div>
      ) : (
        <MapView step={s} />
      )}
    </article>
  );
}
export default function Journey() {
  const [role, setRole] = useState<"관객" | keyof typeof operations>("관객");
  const [index, choose] = useState(0);
  const [pos, move] = useState(0);
  const journey = journeys[index]!;
  const s = journey.steps[pos]!;
  const last = pos === journey.steps.length - 1;
  return (
    <main className="journey">
      <header>
        <div>
          <Link href="/">
            <BrandIcon /> SeatFlow
          </Link>
          <nav>
            {(["관객", "기획자", "입장 담당자"] as const).map((r) => (
              <button
                key={r}
                aria-pressed={role === r}
                onClick={() => setRole(r)}
              >
                {r}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <div className="wrap">
        <small>PHASE 01 &nbsp; / &nbsp; INTERACTIVE DEMO</small>
        <h1>{role === "관객" ? "예매 시나리오" : "공연 운영 흐름"}</h1>
        <p>
          단계별 모의 화면입니다. 실제 좌석이나 결제 내역은 변경되지 않습니다.
        </p>
        {role === "관객" ? (
          <>
            <div className="tabs">
              {journeys.map(({ name }, i) => (
                <button
                  key={name}
                  aria-pressed={index === i}
                  onClick={() => {
                    choose(i);
                    move(0);
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="columns">
              <Preview step={s} />
              <div className="side">
                <section aria-live="polite">
                  <div className="progress">
                    {journey.steps.map((step, i) => (
                      <button
                        key={i}
                        title={step.screen}
                        aria-label={step.screen + " 단계"}
                        aria-current={pos === i ? "step" : undefined}
                        className={i <= pos ? "done" : ""}
                        onClick={() => move(i)}
                      />
                    ))}
                  </div>
                  <div className="line">
                    <small>
                      STEP 0{pos + 1} / 0{journey.steps.length}
                    </small>
                    {s.deadline && <b>남은 시간 {s.deadline}</b>}
                  </div>
                  <h2>{s.screen}</h2>
                  <p>{s.message}</p>
                  <div className="actions">
                    <button
                      disabled={!pos}
                      aria-label="이전 단계"
                      onClick={() => move(pos - 1)}
                    >
                      <ArrowLeft />
                    </button>
                    <button
                      className="next"
                      onClick={() => move(last ? 0 : pos + 1)}
                    >
                      {s.action}
                      {last ? <RotateCcw /> : <ArrowRight />}
                    </button>
                  </div>
                </section>
                <aside>
                  <h3>
                    <Database />
                    서버 상태 <small>시뮬레이션</small>
                  </h3>
                  <dl>
                    {[
                      ["화면 후보 · 미확보", s.candidate],
                      ["내 선점", s.held],
                      ["타인 선점", s.other],
                      ["판매 완료", s.sold],
                      ["주문 SF-001", s.order],
                      ["티켓", s.ticket],
                      ...(s.code ? [["응답", s.code]] : []),
                    ].map(([key, v]) => (
                      <div key={key}>
                        <dt>{key}</dt>
                        <dd>{v || "—"}</dd>
                      </div>
                    ))}
                  </dl>
                </aside>
              </div>
            </div>
          </>
        ) : (
          <div className="ops">
            {operations[role].map(([name, msg], i) => (
              <section key={name}>
                <small>
                  0{i + 1} &nbsp; / &nbsp; {role}
                </small>
                <h2>
                  <Check />
                  {name}
                </h2>
                <p>{msg}</p>
              </section>
            ))}
          </div>
        )}
        <Link className="back" href="/demo">
          <ArrowLeft />
          실제 60초 선점 데모로 돌아가기
        </Link>
      </div>
    </main>
  );
}
