// ============================================================
// The landing engine — ONE route for every DB-driven city/state
// page. The slug IS the whole path segment (/bhubaneswar,
// /cab-booking-in-bhubaneswar, /tour-packages-in-odisha), so no
// string parsing happens here: guards, then an indexed lookup.
//
// Rules this file must keep:
//  - raw fetch only (via landingIndex) — hotelService/cabService
//    are no-store and would turn these pages into prod 500s
//    (see hotels/[slug]/page.tsx's warning);
//  - dynamicParams stays true: publishing from the admin must go
//    live without a redeploy;
//  - guards run BEFORE any fetch so scanner traffic never reaches
//    the backend;
//  - a 404 from the API is a real notFound() — Next caches it, so
//    junk slugs cost one cached lookup, not a DB storm.
// ============================================================

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getLandingBundle,
  getLandingRefs,
  isReservedLandingSlug,
  isSafeLandingSlug,
  type LandingPageType,
} from "@/lib/landingIndex";
import { toMetadata } from "@/services/seoService";
import LandingPageView from "@/components/landing/LandingPageView";
import {
  getAvailability,
  serviceVisible,
  type ServiceKey,
} from "@/lib/availability";
import { cabBootstrap } from "@/lib/cabBootstrap";

export const revalidate = 300;
export const dynamicParams = true;

function claimable(slug: string): boolean {
  return isSafeLandingSlug(slug) && !isReservedLandingSlug(slug);
}

/** Vertical-owned landing pages 404 with their vertical, exactly like
 *  /hotels and /tours do — a published CITY_HOTELS page must not survive the
 *  hotel service being switched off. */
const PAGE_TYPE_SERVICE: Partial<Record<LandingPageType, ServiceKey>> = {
  CITY_CABS: "CAB",
  CITY_CAR_RENTAL: "CAB",
  PLACE_CABS: "CAB",
  CITY_HOTELS: "HOTEL",
  STATE_HOTELS: "HOTEL",
  CITY_TOURS: "TOUR",
  STATE_TOURS: "TOUR",
};

export async function generateStaticParams() {
  const refs = await getLandingRefs();
  // A rogue reserved slug in the DB must never break the build or
  // shadow a real route at prerender time.
  return refs.filter((r) => claimable(r.slug)).map((r) => ({ slug: r.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  if (!claimable(slug)) return {};
  const [data, av] = await Promise.all([getLandingBundle(slug), getAvailability()]);
  if (!data) return {};
  const service = data.page_type ? PAGE_TYPE_SERVICE[data.page_type] : undefined;
  if (service && !serviceVisible(av, service)) return {};
  return toMetadata(
    {
      title: data.seo.title,
      description: data.seo.description,
      keywords: data.seo.keywords,
      image: data.seo.og_image_url ?? data.hero.image_url ?? undefined,
    },
    data.seo.canonical_path,
  );
}

export default async function LandingPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!claimable(slug)) notFound();
  const [data, av] = await Promise.all([getLandingBundle(slug), getAvailability()]);
  if (!data) notFound();
  const service = data.page_type ? PAGE_TYPE_SERVICE[data.page_type] : undefined;
  if (service && !serviceVisible(av, service)) notFound();
  // The hub and the car-rental page open with a booking form instead of a CTA
  // that sends the visitor elsewhere. Both prefill the city as pickup; the
  // form's trip type is chosen per page so a car-rental visitor starts on the
  // daily (with-driver) product, not a point-to-point local trip.
  const showCabSearch =
    (data.page_type === "CITY_HUB" ||
      data.page_type === "CITY_CAR_RENTAL") &&
    serviceVisible(av, "CAB");
  // Pills and selected city come from these feeds so the first paint is the
  // real widget, not "Loading trip types…".
  const cab = showCabSearch ? await cabBootstrap() : null;
  return (
    <LandingPageView
      data={data}
      showCabSearch={showCabSearch}
      initialTripTypes={cab?.tripTypes}
      initialCities={cab?.cities}
    />
  );
}
