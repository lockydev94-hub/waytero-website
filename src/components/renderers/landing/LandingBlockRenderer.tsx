// ============================================================
// LandingBlockRenderer — the one switch that turns a payload
// block into a component. Mirrors HomepageServer's SectionSwitch
// but for the landing `blocks[]` union.
//
// Contract: unknown block.type renders null, never throws — the
// backend ignores unrecognised types on read, and a page must not
// 500 because a newer block type shipped before this bundle did.
// File: src/components/renderers/landing/LandingBlockRenderer.tsx
// ============================================================

import type { LandingBlock, LandingBundle } from "@/lib/landingIndex";
import { tourCityPath } from "@/lib/cityRoutes";
import LandingProse from "@/components/landing/LandingProse";
import LandingHighlights from "@/components/landing/LandingHighlights";
import LandingStatsStrip from "@/components/landing/LandingStatsStrip";
import LandingGallery from "@/components/landing/LandingGallery";
import LandingFaq from "@/components/landing/LandingFaq";
import FareTable from "@/components/landing/FareTable";
import VehicleCardGrid from "@/components/landing/VehicleCardGrid";
import LandingHotelGrid from "@/components/landing/LandingHotelGrid";
import LandingTourGrid from "@/components/landing/LandingTourGrid";
import LandingSteps from "@/components/landing/LandingSteps";
import CtaBand from "@/components/landing/CtaBand";
import InternalLinkCluster from "@/components/landing/InternalLinkCluster";

export default function LandingBlockRenderer({
  block,
  data,
}: {
  block: LandingBlock;
  data: LandingBundle;
}) {
  // A city or place page knows where the cab starts, so fare rows and fleet
  // cards can deep-link to the results page with that pickup, the city and the
  // sample distance already set. State pages have neither and stay
  // informational.
  const bookingCityId =
    data.scope.city_id ?? (data.scope.kind === "city" ? data.scope.id : null);
  const booking = bookingCityId
    ? {
        cityId: bookingCityId,
        pickup: data.scope.display_name,
        lat: data.scope.latitude,
        lng: data.scope.longitude,
        distanceKm: data.meta.sample_distance_km,
      }
    : null;

  switch (block.type) {
    case "prose":
      return <LandingProse title={block.title} body={block.body} />;
    case "highlights":
      return <LandingHighlights highlights={data.highlights} title={block.title} />;
    case "stats":
      return <LandingStatsStrip stats={data.stats} title={block.title} />;
    case "gallery":
      return <LandingGallery tiles={data.gallery} title={block.title} />;
    case "faq":
      return <LandingFaq faqs={data.faqs} />;
    case "fare_matrix":
      return (
        <FareTable
          rows={data.cab_fares}
          title={block.title}
          gst={data.gst}
          booking={booking}
        />
      );
    case "vehicle_grid":
      return (
        <VehicleCardGrid
          vehicles={data.vehicles}
          title={block.title}
          ctaLink={data.cta.link}
          booking={booking}
          bookableIds={data.vehicles
            .filter((v) => v.bookable !== false)
            .map((v) => v.id)}
        />
      );
    case "hotel_grid":
      return (
        <LandingHotelGrid
          hotels={data.hotels}
          title={block.title}
          cityName={data.scope.kind === "city" ? data.scope.name : null}
        />
      );
    case "tour_grid":
      return (
        <LandingTourGrid
          tours={data.tours}
          title={block.title}
          resultsHref={
            data.scope.kind === "city"
              ? (data.siblings.find((s) => s.page_type === "CITY_TOURS")?.href ??
                tourCityPath(data.scope.name))
              : "/tours"
          }
        />
      );
    case "steps":
      return <LandingSteps title={block.title} serviceType={data.service_type} />;
    case "cta_band":
      return <CtaBand data={data} />;
    case "internal_links":
      return (
        <InternalLinkCluster
          title={block.title}
          siblings={data.siblings}
          nearby={data.nearby}
        />
      );
    default:
      return null;
  }
}
