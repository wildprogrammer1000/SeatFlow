import type { MetadataRoute } from "next";
import { site, performances, eventUrl } from "./seo";

export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const events = await performances();
  return [
    { url: site.href },
    ...(events ?? []).map(({ id }) => ({ url: eventUrl(id) })),
  ];
}
