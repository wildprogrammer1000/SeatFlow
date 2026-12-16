export type User = { name: string; username: string; role: string; id: string };
export async function api<T>(path: string, data?: object): Promise<T> {
  const res = await fetch(
    "/api/" + path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : { cache: "no-store" },
  );
  if (!res.ok) {
    if (res.status === 401 && path === "auth/me") return null as T;
    throw Error(
      (await res.json().catch(() => null))?.message ||
        "서버에 연결하지 못했습니다.",
    );
  }
  return res.json();
}
