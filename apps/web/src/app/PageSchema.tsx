import { headers } from "next/headers";
import { publicPages, type PublicId } from "./publicPages";
import { site } from "./seo";

export async function PageSchema({ id }: { id: PublicId }) {
  const { title, description, path } = publicPages[id];
  const schema = {
    "@context": "https://schema.org",
    "@type": id === "about" ? "AboutPage" : "TechArticle",
    name: title,
    headline: title,
    description,
    url: new URL(path, site).href,
    inLanguage: "ko-KR",
    isPartOf: { "@type": "WebSite", name: "SeatFlow", url: site.href },
  };
  return (
    <script
      nonce={(await headers()).get("x-nonce") ?? undefined}
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(schema).replace(/</g, "\\u003c"),
      }}
    />
  );
}
