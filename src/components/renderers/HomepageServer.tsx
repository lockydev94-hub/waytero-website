import type { BandTone, PublicHomepage, HomepageSection } from "@/types/cms";
import {
  publicCmsService,
  type HomepageBandCounts,
  type PublicOfferSlide,
} from "@/services/publicCms";
import {
  HeroSection,
  HeroMarquee,
  ServicesSection,
  RideTypesSection,
  CabFleetSection,
  WhyUsSection,
  TourPackagesSection,
  TestimonialsSection,
  StatsSection,
  PartnersSection,
  PartnerCtaSection,
  PopularDestinationsSection,
  PopularRoutesSection,
  PopularCitiesSection,
  FeaturedHotelsSection,
  HowItWorksSection,
  OffersSection,
  FaqSection,
  NewsletterSection,
  AppDownloadSection,
  BlogSection,
} from "./index";
import { Skeleton } from "@/components/ui";
import IntentBanner from "@/components/sections/IntentBanner";
import HeroStatsStrip from "@/components/renderers/HeroStatsStrip";
import LandmarksSection from "@/components/renderers/LandmarksSection";
import { getLandingRefs, type LandingRef } from "@/lib/landingIndex";
import {
  getAvailability,
  hiddenServices,
  stripHiddenServiceTree,
  type ServiceKey,
} from "@/lib/availability";
import type { PublicCity, PublicTripType } from "@/services/cabService";
import { cabBootstrap } from "@/lib/cabBootstrap";
import { fetchHomepageFleet, type HomepageFleet } from "@/lib/cabFleet";
import { fetchGuestReviews, type ReviewSummary } from "@/lib/reviews";
import JsonLd, { faqPageSchema } from "@/components/sections/JsonLd";

/** Synthetic band ids. Negative so they can never collide with a CMS row. */
const LANDMARKS_BAND_ID = -1;
const CAB_FLEET_BAND_ID = -2;

/** Section keys whose content is sourced from a single vertical — hidden
 *  site-wide when that vertical is disabled or has zero real supply. */
const SECTION_SERVICE: Record<string, ServiceKey> = {
  TOUR_PACKAGES: "TOUR",
  POPULAR_DESTINATIONS: "TOUR",
  FEATURED_HOTELS: "HOTEL",
  // Ride types are cab trip types — with the cab vertical off there is
  // nothing for the cards to open.
  RIDE_TYPES: "CAB",
  // Route pills are cab corridors priced by the cab fare engine.
  POPULAR_ROUTES: "CAB",
  // City pills fall back to /tours when a city has no published landing
  // page, so the band goes with the tours vertical.
  POPULAR_CITIES: "TOUR",
};

/** Bands that are never part of the light alternation: the hero paints its
 *  own imagery, STATS and NEWSLETTER are navy. None of them takes a slot, so
 *  a dark band between two lights does not break the rhythm. */
const DARK_BANDS = new Set(["HERO", "NEWSLETTER"]);

/** Bands that fetch their own rows and disappear when there are none. The
 *  counts endpoint mirrors the filters those fetches apply. */
const COUNT_BANDS: Partial<Record<string, keyof HomepageBandCounts>> = {
  FEATURED_HOTELS: "FEATURED_HOTELS",
  POPULAR_DESTINATIONS: "POPULAR_DESTINATIONS",
  POPULAR_ROUTES: "POPULAR_ROUTES",
  POPULAR_CITIES: "POPULAR_CITIES",
  TOUR_PACKAGES: "TOUR_PACKAGES",
  BLOG: "BLOG",
};

/** Bands whose content is an admin-authored array on the variant payload.
 *  Each renderer returns null when its own array is empty. */
const VARIANT_LIST_KEYS: Record<string, string> = {
  FAQ: "faqs",
  HOW_IT_WORKS: "steps",
  PARTNERS: "partners",
  STATS: "stats",
};

/**
 * Would this band actually paint? The homepage alternates its light bands
 * white / off-white, and the alternation only holds if the walk skips the
 * bands that render nothing — which is why this has to be answered before
 * the children run, not after.
 *
 * `counts` is null when the endpoint is unreachable; the caller then leaves
 * every band on its own literal background rather than guessing.
 */
function bandWillPaint(
  section: HomepageSection,
  hidden: ServiceKey[],
  offers: PublicOfferSlide[],
  counts: HomepageBandCounts | null,
  reviews: ReviewSummary | null,
): boolean {
  const v = section.variant || {};
  // Reviews are no longer CMS copy: the band paints only when the booking
  // database has approved feedback to show.
  if (section.section_key === "TESTIMONIALS")
    return !!reviews && reviews.items.length > 0;
  const listKey = VARIANT_LIST_KEYS[section.section_key];
  if (listKey) return Array.isArray(v[listKey]) && (v[listKey] as unknown[]).length > 0;

  const countKey = COUNT_BANDS[section.section_key];
  if (countKey) return counts ? counts[countKey] > 0 : true;

  if (section.section_key === "OFFERS")
    return offers.some((o) => !hidden.includes(o.service_type));

  if (section.section_key === "RIDE_TYPES") {
    // Same rule as SERVICES: no admin list → the renderer's five defaults,
    // an explicitly emptied list → nothing at all.
    const items = Array.isArray(v.items) ? (v.items as unknown[]) : null;
    return items === null ? true : items.length > 0;
  }

  if (section.section_key === "SERVICES") {
    // With no admin list the renderer shows its four defaults, which only
    // vanish together if every vertical is hidden at once.
    const items = Array.isArray(v.items) ? (v.items as { link?: string }[]) : null;
    return items === null ? true : items.length > 0;
  }

  return true;
}

/**
 * Server-rendered variant of HomepageRenderer.
 * Prefetches the CMS payload at request time so the homepage is SEO-friendly
 * (server-rendered HTML) and falls back to sensible defaults if the CMS is
 * down or returns nothing.
 */
export default async function HomepageServer() {
  const [rawData, av, offers, counts, landingRefs, cab, reviews, fleet] =
    await Promise.all([
      publicCmsService.getHomepage(),
      getAvailability(),
      publicCmsService.getOffers(),
      publicCmsService.getHomepageBandCounts(),
      getLandingRefs(),
      cabBootstrap(),
      // Approved guest feedback, straight from the booking database.
      fetchGuestReviews({ limit: 12 }),
      // The live city fleet, injected under Ride Types. Null when the price
      // card cannot be read — the band is then left out entirely.
      fetchHomepageFleet(6),
    ]);
  const hidden = hiddenServices(av);
  // Band copy is admin-authored inside `variant`, so a switched-off vertical
  // is removed from the strings as well as its links and sections.
  const data = stripHiddenServiceTree(rawData, hidden);
  const sections = (data?.sections?.length ? data.sections : defaultSections()) as HomepageSection[];
  const storeLinks = data?.footer?.app_store_links;

  const visible = sections.filter(
    (s) =>
      !bandIsHiddenByService(s, hidden) &&
      bandWillPaint(s, hidden, offers, counts, reviews),
  );

  // Place pages get a band of their own directly under the tours band — the
  // one place on the homepage where someone has just been looking at trips
  // and might reasonably want a pickup point. It only exists when there is at
  // least one published place page and the cab vertical is on, so the light
  // alternation below never counts a band that will not paint.
  const places = landingRefs.filter((r) => r.page_type === "PLACE_CABS");
  const showLandmarks = places.length > 0 && !hidden.includes("CAB");
  const showFleet = !!fleet && fleet.cars.length > 0 && !hidden.includes("CAB");
  const bands: HomepageSection[] = [];
  for (const s of visible) {
    bands.push(s);
    // The fleet showcase belongs immediately under Choose Your Ride Type:
    // trip types answer "what kind of journey", the cars answer "which cab".
    if (showFleet && s.section_key === "RIDE_TYPES") {
      bands.push({
        id: CAB_FLEET_BAND_ID,
        section_key: "CAB_FLEET",
        display_order: s.display_order,
        is_active: true,
        service_type: "CAB",
        variant: {},
      });
    }
    if (showLandmarks && s.section_key === "TOUR_PACKAGES") {
      bands.push({
        id: LANDMARKS_BAND_ID,
        section_key: "LANDMARKS",
        display_order: s.display_order,
        is_active: true,
        service_type: "CAB",
        variant: {},
      });
    }
  }

  // Walk the bands that will really render and hand the light ones their
  // background in strict alternation, starting white under the dark hero.
  const tones = new Map<number, BandTone>();
  if (counts) {
    let light = 0;
    for (const s of bands) {
      if (DARK_BANDS.has(s.section_key)) continue;
      tones.set(s.id, light++ % 2 === 0 ? "white" : "muted");
    }
  }

  // The FAQ band is admin-authored; mirror its visible questions as FAQPage
  // structured data so Google can read the Q&A without executing the
  // accordion. Only non-empty pairs are emitted.
  const faqVariant = bands.find((s) => s.section_key === "FAQ")?.variant as
    | Record<string, unknown>
    | undefined;
  const faqItems = ((faqVariant?.faqs ?? []) as Array<{
    question?: string;
    answer?: string;
  }>).filter((f) => f.question?.trim() && f.answer?.trim());

  return (
    <>
      {faqItems.length > 0 && <JsonLd data={faqPageSchema(faqItems as { question: string; answer: string }[])} />}
      {bands.map((s) => (
        <SectionSwitch
          key={s.id}
          section={s}
          hidden={hidden}
          offers={offers}
          bg={tones.get(s.id)}
          storeLinks={storeLinks}
          places={places}
          tripTypes={cab.tripTypes}
          cities={cab.cities}
          reviews={reviews}
          fleet={fleet}
        />
      ))}
    </>
  );
}

/** A band bound to a vertical that is switched off site-wide. */
function bandIsHiddenByService(section: HomepageSection, hidden: ServiceKey[]): boolean {
  const boundService =
    SECTION_SERVICE[section.section_key] ??
    ((section.service_type === "CAB" || section.service_type === "HOTEL" || section.service_type === "TOUR")
      ? section.service_type
      : undefined);
  return !!boundService && hidden.includes(boundService);
}

function SectionSwitch({
  section,
  hidden,
  offers,
  bg,
  storeLinks,
  places,
  tripTypes,
  cities,
  reviews,
  fleet,
}: {
  section: HomepageSection;
  hidden: ServiceKey[];
  offers: PublicOfferSlide[];
  bg?: BandTone;
  /** Footer settings' app_store_links — the app band's store badges. */
  storeLinks?: { android?: string; ios?: string };
  /** Published PLACE_CABS refs — the synthetic places band's rows. */
  places?: LandingRef[];
  /** Server-fetched cab pills so the hero search SSRs with real content. */
  tripTypes?: PublicTripType[];
  cities?: PublicCity[];
  /** Approved guest feedback for the testimonials band. */
  reviews?: ReviewSummary | null;
  /** Live city fleet for the synthetic band under Ride Types. */
  fleet?: HomepageFleet | null;
}) {
  const v = section.variant || {};
  // CMS can bind a section to a service type; the section keys above are
  // bound implicitly by their data source. Either way: hidden vertical →
  // no section (owner rule: no "coming soon" fakery for unavailable
  // verticals — the panel disappears entirely).
  if (bandIsHiddenByService(section, hidden)) return null;

  switch (section.section_key) {
    case "HERO":
      return (
        <>
          {/* The hero and its proof band share one viewport: the wrapper takes
              the height left under the header and the hero flexes into it, so
              the card, the photo and the four figures are all on the first
              screen together — as in the design. */}
          <div className="lg:flex lg:min-h-[calc(100svh-105px)] lg:flex-col">
            <HeroSection
              variant={v}
              serviceType={section.service_type}
              hiddenServices={hidden}
              offers={offers}
              initialTripTypes={tripTypes}
              initialCities={cities}
            />
            {/* Four-cell proof band welded to the hero's bottom edge (design). */}
            <HeroStatsStrip variant={v} />
          </div>
          {/* Coupon strip on the hero's bottom edge — a sibling because the
              hero clips its own overflow. */}
          <HeroMarquee variant={v} />
          {/* Inline airport/station nudge — client reads local intent. */}
          <IntentBanner />
        </>
      );
    case "SERVICES":
      return <ServicesSection variant={v} hidden={hidden} bg={bg} />;
    case "RIDE_TYPES":
      return <RideTypesSection variant={v} bg={bg} />;
    case "CAB_FLEET":
      return fleet ? <CabFleetSection fleet={fleet} bg={bg} /> : null;
    case "WHY_US":
      return <WhyUsSection variant={v} bg={bg} />;
    case "TOUR_PACKAGES":
      return <TourPackagesSection variant={v} bg={bg} />;
    case "LANDMARKS":
      return <LandmarksSection places={places ?? []} bg={bg} />;
    case "TESTIMONIALS":
      return <TestimonialsSection variant={v} bg={bg} reviews={reviews} />;
    case "STATS":
      return <StatsSection variant={v} bg={bg} />;
    case "PARTNERS":
      return <PartnersSection variant={v} bg={bg} />;
    case "CTA":
      // The homepage closes on partner recruitment; the “Ready for your next
      // journey?” band still serves the marketing pages (CtaSection).
      return <PartnerCtaSection variant={v} bg={bg} />;
    case "POPULAR_DESTINATIONS":
      return <PopularDestinationsSection variant={v} bg={bg} />;
    case "POPULAR_ROUTES":
      return <PopularRoutesSection variant={v} bg={bg} wide />;
    case "POPULAR_CITIES":
      return <PopularCitiesSection variant={v} bg={bg} />;
    case "FEATURED_HOTELS":
      return <FeaturedHotelsSection variant={v} bg={bg} />;
    case "HOW_IT_WORKS":
      return <HowItWorksSection variant={v} bg={bg} />;
    case "OFFERS":
      return <OffersSection variant={v} hidden={hidden} offers={offers} bg={bg} />;
    case "FAQ":
      return <FaqSection variant={v} bg={bg} />;
    case "NEWSLETTER":
      return <NewsletterSection variant={v} />;
    case "APP_DOWNLOAD":
      return <AppDownloadSection variant={v} bg={bg} storeLinks={storeLinks} />;
    case "BLOG":
      return <BlogSection variant={v} bg={bg} />;
    default:
      return null;
  }
}

function defaultSections(): HomepageSection[] {
  return [
    { id: 1, section_key: "HERO", display_order: 1, is_active: true, service_type: null, variant: {} },
    { id: 2, section_key: "OFFERS", display_order: 2, is_active: true, service_type: null, variant: {} },
    { id: 3, section_key: "SERVICES", display_order: 3, is_active: true, service_type: null, variant: {} },
    { id: 19, section_key: "RIDE_TYPES", display_order: 4, is_active: true, service_type: null, variant: {} },
    { id: 4, section_key: "POPULAR_DESTINATIONS", display_order: 4, is_active: true, service_type: null, variant: {} },
    { id: 5, section_key: "POPULAR_ROUTES", display_order: 5, is_active: true, service_type: null, variant: {} },
    { id: 6, section_key: "POPULAR_CITIES", display_order: 6, is_active: true, service_type: null, variant: {} },
    { id: 7, section_key: "FEATURED_HOTELS", display_order: 7, is_active: true, service_type: null, variant: {} },
    { id: 8, section_key: "TOUR_PACKAGES", display_order: 8, is_active: true, service_type: null, variant: {} },
    { id: 9, section_key: "WHY_US", display_order: 9, is_active: true, service_type: null, variant: {} },
    { id: 10, section_key: "HOW_IT_WORKS", display_order: 10, is_active: true, service_type: null, variant: {} },
    { id: 11, section_key: "TESTIMONIALS", display_order: 11, is_active: true, service_type: null, variant: {} },
    { id: 12, section_key: "STATS", display_order: 12, is_active: true, service_type: null, variant: {} },
    { id: 13, section_key: "PARTNERS", display_order: 13, is_active: true, service_type: null, variant: {} },
    { id: 14, section_key: "CTA", display_order: 14, is_active: true, service_type: null, variant: {} },
    { id: 15, section_key: "FAQ", display_order: 15, is_active: true, service_type: null, variant: {} },
    { id: 16, section_key: "NEWSLETTER", display_order: 16, is_active: true, service_type: null, variant: {} },
    { id: 17, section_key: "APP_DOWNLOAD", display_order: 17, is_active: true, service_type: null, variant: {} },
    { id: 18, section_key: "BLOG", display_order: 18, is_active: true, service_type: null, variant: {} },
  ];
}