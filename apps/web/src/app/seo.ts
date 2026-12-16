import "server-only";
import { cache } from "react";
import type { EventInfo } from "./Catalog";

export const site = new URL(process.env.SITE_URL || "http://127.0.0.1:3200");
export const eventUrl = (id: string) =>
  new URL("/?" + new URLSearchParams({ performance: id }), site).href;

async function load<T>(path: string): Promise<T | undefined> {
  try {
    const response = await fetch(
      (process.env.API_ORIGIN || "http://127.0.0.1:4200") +
        "/performances" +
        path,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(2500),
      },
    );
    if (!response.ok) return undefined;
    return (await response.json()) as T;
  } catch {
    // A temporarily unavailable API must not prevent the client from retrying.
    return undefined;
  }
}
export const performances = cache(() => load<EventInfo[]>(""));
export const performanceById = cache((id: string) =>
  id === "." || id === ".."
    ? undefined
    : load<EventInfo>("/" + encodeURIComponent(id)),
);
