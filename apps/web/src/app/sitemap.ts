import type { MetadataRoute } from "next";
import { publicPages } from "./publicPages";
import { site, performances, eventUrl } from "./seo";

export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const events = await performances();
  return [
    { url: site.href },
    ...Object.values(publicPages).map(({ path }) => ({
      url: new URL(path, site).href,
    })),
    ...(events ?? []).map(({ id }) => ({ url: eventUrl(id) })),
  ];
}
