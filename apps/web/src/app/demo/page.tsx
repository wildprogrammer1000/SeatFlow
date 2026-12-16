"use client";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useMutation,
} from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
const url = "/api/seats";
export default function Page() {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <Seats />
    </QueryClientProvider>
  );
}
function Seats() {
  const seats = useQuery({
    queryKey: ["seats"],
    refetchInterval: 1500,
    queryFn: async (): Promise<{ id: string; held: boolean }[]> => {
      const response = await fetch(url);
      if (!response.ok) throw Error();
      return response.json();
    },
  });
  const hold = useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(url + "/" + id + "/hold", { method: "POST" });
      if (!r.ok) throw Error();
      return id;
    },
    onSettled: () => seats.refetch(),
  });
  return (
    <main className="max-w-2xl mx-auto px-4 py-12">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">
          <Link href="/">SeatFlow</Link>
        </h1>
        <Link
          className="text-sm font-bold text-teal-800 hover:underline"
          href="/journey"
        >
          예매 시나리오 체험 →
        </Link>
      </div>
      <p className="mt-8 mb-5 text-slate-600">
        좌석을 선택하면 60초 동안 선점됩니다. 회색 좌석은 선택할 수 없습니다.
      </p>
      <section className="bg-white shadow-sm rounded-3xl p-4 sm:p-10">
        <div className="bg-slate-800 text-white text-center text-xs tracking-[.5em] rounded-t-xl py-3 mb-10">
          STAGE
        </div>
        <div className="grid grid-cols-8 gap-1 sm:gap-3">
          {seats.data?.map(({ id, held }) => (
            <button
              key={id}
              disabled={held || hold.isPending}
              onClick={() => hold.mutate(id)}
              className="aspect-square text-xs sm:text-sm font-semibold rounded-md bg-teal-100 text-teal-900 hover:bg-teal-300 disabled:bg-slate-200 disabled:text-slate-500"
            >
              {id}
            </button>
          ))}
        </div>
        <p role="status" className="text-center mt-8 text-sm">
          {seats.isError
            ? "서버 연결을 확인하세요."
            : seats.isPending
              ? "좌석 불러오는 중…"
              : hold.isError
                ? "선점하지 못했습니다. 다시 선택하세요."
                : hold.data
                  ? hold.data + " 선점 요청 성공"
                  : "좌석을 선택하세요."}
        </p>
      </section>
    </main>
  );
}
