import type { Metadata } from "next";
import HomepageServer from "@/components/renderers/HomepageServer";
import JsonLd, {
  itemList,
  webPageSchema,
} from "@/components/sections/JsonLd";
import { resolveSeo, toMetadata } from "@/services/seoService";
import {
  getAvailability,
  serviceVisible,
  visibleServicesPhrase,
} from "@/lib/availability";

// ── Page-level SEO (SSR) — DB-driven with static fallback ────────────────────
export async function generateMetadata(): Promise<Metadata> {
  const seo = await resolveSeo("home");
  return toMetadata(seo, "/");
}

// Server-rendered for SEO — CMS payload fetched server-side with a
// 60s revalidate window; falls back to bundled defaults if the CMS is down.
export const revalidate = 60;

async function HomeJsonLd() {
  // Structured data is read by crawlers that never see the page's own
  // visibility rules, so a closed vertical must be dropped here as well.
  const av = await getAvailability();
  const services = [
    ...(serviceVisible(av, "CAB")
      ? [{ name: "Cab booking", path: "/cabs" }]
      : []),
    ...(serviceVisible(av, "HOTEL")
      ? [{ name: "Hotel booking", path: "/hotels" }]
      : []),
    ...(serviceVisible(av, "TOUR")
      ? [{ name: "Tour packages", path: "/tours" }]
      : []),
  ];
  const phrase = visibleServicesPhrase(av);
  return (
    <>
      <JsonLd
        data={webPageSchema({
          name: `WayTero — ${phrase}`,
          description: `Book ${phrase} across the cities WayTero serves, with upfront pricing and verified partners.`,
          path: "/",
        })}
      />
      {services.length > 0 && (
        <JsonLd data={itemList("WayTero travel services", services)} />
      )}
    </>
  );
}

export default function HomePage() {
  return (
    <>
      <HomeJsonLd />
      <HomepageServer />
    </>
  );
}