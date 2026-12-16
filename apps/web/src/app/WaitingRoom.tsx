"use client";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { UsersRound } from "lucide-react";
import { api } from "./accountApi";

type Place = { position: number; waiting: number; admitted: boolean };
export default function WaitingRoom({
  showId,
  userId,
  back,
  enter,
}: {
  showId: string;
  userId: string;
  back: string;
  enter: () => void;
}) {
  const path = "showtimes/" + encodeURIComponent(showId) + "/queue";
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const place = useQuery({
    queryKey: ["line", showId, userId],
    gcTime: 0,
    retry: false,
    enabled: !leaving,
    queryFn: () => api<Place>(path, { action: "join" }),
    refetchInterval: (q) => (q.state.error ? 5000 : 2000),
  });
  useEffect(() => {
    if (place.data?.admitted && !leaving) enter();
  }, [place.data, leaving, enter]);
  async function leave() {
    setLeaving(true);
    try {
      await api(path, { action: "leave" });
      router.replace(back);
    } catch {
      setFailed(true);
      setLeaving(false);
    }
  }
  const rank = place.data?.position;
  return (
    <section className="waitingRoom">
      <UsersRound size={32} />
      <h2>예매 대기 중</h2>
      <div aria-live="polite">
        {rank ? (
          <>
            <span>내 순번</span>
            <strong>{rank.toLocaleString("ko-KR")}번째</strong>
            <p>
              내 앞에 {(rank - 1).toLocaleString("ko-KR")}명 · 총{" "}
              {place.data?.waiting.toLocaleString("ko-KR")}명 대기
            </p>
          </>
        ) : (
          <p>입장 순서를 확인하고 있습니다.</p>
        )}
      </div>
      <p>
        차례가 되면 좌석 선택 화면이 자동으로 열립니다.
        <br />
        새로고침해도 순번이 유지됩니다. 90초 이상 연결이 끊기면 다시 대기해야
        합니다.
      </p>
      {place.error && (
        <p role="alert">{place.error.message} 자동으로 다시 확인합니다.</p>
      )}
      {failed && (
        <p role="alert">대기 취소에 실패했습니다. 다시 시도해 주세요.</p>
      )}
      <button disabled={leaving || place.isFetching} onClick={leave}>
        대기 취소
      </button>
    </section>
  );
}
