import JsonLd, {
  faqPageSchema,
  breadcrumbList,
  citySchema,
  serviceSchema,
  placeCabSchema,
  itemList,
  webPageSchema,
} from "@/components/sections/JsonLd";
import LandingHero from "@/components/landing/LandingHero";
import PlaceCabHero from "@/components/landing/PlaceCabHero";
import ServiceTypeSelector from "@/components/landing/ServiceTypeSelector";
import LandingBlockRenderer from "@/components/renderers/landing/LandingBlockRenderer";
import CabSearchForm from "@/components/sections/CabSearchForm";
import StickyCtaBar from "@/components/landing/StickyCtaBar";
import type { LandingBundle } from "@/lib/landingIndex";
import type { PublicCity, PublicTripType } from "@/services/cabService";

// ============================================================
// LandingPageView — server composition of a landing page: the
// structured-data block, hero, (hub) service switch, the ordered
// blocks, and the mobile sticky CTA. Kept separate from the route
// so the route stays a thin load→404→render shell.
// ============================================================

const HOME_CRUMB = { name: "Home", path: "/" };

function buildJsonLd(data: LandingBundle) {
  const canonical = data.seo.canonical_path;
  const scopeLabel = data.scope.display_name;

  // Vertical pages breadcrumb up through the city hub; the hub (and the
  // hub-only crumb) come from the payload's siblings, so we never rebuild
  // the hub slug from a name and risk drifting from the backend's rule.
  const hub = data.siblings.find((s) => s.page_type === "CITY_HUB");
  const crumbs = [HOME_CRUMB];
  if (data.page_type !== "CITY_HUB" && hub) {
    crumbs.push({ name: scopeLabel, path: hub.href });
  }
  crumbs.push({ name: scopeLabel, path: canonical });

  const nodes: Record<string, unknown>[] = [
    webPageSchema({
      name: data.seo.title,
      description: data.seo.description,
      path: canonical,
      image: data.seo.og_image_url ?? data.hero.image_url,
    }),
    breadcrumbList(crumbs),
    data.page_type === "CITY_HUB"
      ? citySchema({
          name: scopeLabel,
          description: data.seo.description,
          path: canonical,
          regionName: data.scope.state_name,
          latitude: data.scope.latitude,
          longitude: data.scope.longitude,
        })
      : data.page_type === "PLACE_CABS" && data.scope.place
        ? placeCabSchema({
            name: scopeLabel,
            description: data.seo.description,
            path: canonical,
            kind: data.scope.place.kind,
            code: data.scope.place.code,
            city_name: data.scope.city_name,
            latitude: data.scope.latitude,
            longitude: data.scope.longitude,
            fares: data.cab_fares,
          })
        : serviceSchema({
            name: data.seo.title,
            description: data.seo.description,
            path: canonical,
            areaName: scopeLabel,
            areaType: data.scope.kind === "state" ? "State" : "City",
            serviceType: data.service_type ?? "Travel",
            offer: offerFrom(data),
          }),
  ];

  const hasFaq =
    data.blocks.some((b) => b.type === "faq") &&
    data.faqs.some((f) => f.question?.trim() && f.answer?.trim());
  if (hasFaq) nodes.push(faqPageSchema(data.faqs));

  if (data.hotels.length)
    nodes.push(
      itemList(
        `Hotels in ${scopeLabel}`,
        data.hotels.map((h) => ({
          name: h.hotel_name,
          path: `/hotels/${h.slug ?? h.id}`,
        })),
      ),
    );
  if (data.tours.length)
    nodes.push(
      itemList(
        `Tour packages in ${scopeLabel}`,
        data.tours.map((t) => ({
          name: t.package_name,
          path: `/tours/${t.slug ?? t.id}`,
        })),
      ),
    );

  return nodes;
}

function offerFrom(data: LandingBundle) {
  const low =
    data.prices.hotel_from ?? data.prices.tour_from ?? data.prices.cab_from ?? null;
  const count =
    (data.prices.hotel_count ?? 0) +
    (data.prices.tour_count ?? 0) +
    (data.prices.vehicle_count ?? 0);
  if (low == null || !count) return null;
  return { lowPrice: low, offerCount: count };
}

export default function LandingPageView({
  data,
  showCabSearch = false,
  initialTripTypes,
  initialCities,
}: {
  data: LandingBundle;
  /** Cab vertical is open — the city hub then opens with a pre-filled search
   *  card instead of a CTA that sends the visitor to another page. */
  showCabSearch?: boolean;
  /** Server-fetched cab feeds so the hero form's first paint carries the
   *  real trip-type pills and the selected city. */
  initialTripTypes?: PublicTripType[];
  initialCities?: PublicCity[];
}) {
  const jsonLd = buildJsonLd(data);
  const carRental = data.page_type === "CITY_CAR_RENTAL";
  const citySearch =
    showCabSearch &&
    (data.page_type === "CITY_HUB" || carRental) &&
    data.scope.kind === "city" ? (
      <>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
          <p className="text-sm font-extrabold tracking-tight text-ink">
            {carRental
              ? `Book a car in ${data.scope.display_name}`
              : `Book a cab in ${data.scope.display_name}`}
          </p>
          <p className="text-[11px] text-ink-4">
            {carRental
              ? "Pickup pre-filled, driver included — choose your package"
              : `Pickup pre-filled in ${data.scope.display_name} — choose your trip`}
          </p>
        </div>
        <CabSearchForm
          variant="hero"
          initialTripType={carRental ? "DAILY" : "LOCAL"}
          initialTripTypes={initialTripTypes}
          initialCities={initialCities}
          initialPickup={{
            label: data.scope.display_name,
            lat: data.scope.latitude,
            lng: data.scope.longitude,
            city_id: data.scope.city_id ?? data.scope.id,
            city_name: data.scope.name,
          }}
        />
      </>
    ) : undefined;

  return (
    <>
      {jsonLd.map((node, i) => (
        <JsonLd key={i} data={node} />
      ))}

      {/* A place page with no curated photo is a booking entry point, not a
          brochure: the dark hero carries a pre-filled search card. Admin-
          uploaded hero photos keep the standard photo treatment. */}
      {data.page_type === "PLACE_CABS" && data.hero.image_source === "gradient" ? (
        <PlaceCabHero data={data} />
      ) : (
        <LandingHero data={data} searchCard={citySearch} />
      )}

      {data.page_type === "CITY_HUB" && (
        <ServiceTypeSelector siblings={data.siblings} scopeName={data.scope.display_name} />
      )}

      {data.blocks.map((block, i) => (
        <LandingBlockRenderer key={`${block.type}-${i}`} block={block} data={data} />
      ))}

      <StickyCtaBar data={data} />
      {/* keep the mobile sticky bar from covering the footer's last row */}
      <div className="h-16 md:hidden" aria-hidden />
    </>
  );
}
