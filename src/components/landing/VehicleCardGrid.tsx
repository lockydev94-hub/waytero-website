import Image from "next/image";
import Link from "next/link";
import { Users, Briefcase, ArrowRight } from "lucide-react";
import { Container, Section, SectionHeader, MotionStagger, MotionStaggerItem } from "@/components/ui";
import { enumLabel } from "./format";
import type { LandingVehicle } from "@/lib/landingIndex";
import type { FareTableBooking } from "./FareTable";
import { categorySlug } from "@/lib/cabFleet";

// ============================================================
// VehicleCardGrid — the "choose your vehicle" rail on cab pages.
//
// On city/place pages each card is a booking entry point: it opens the
// results page with the page's place as pickup and the clicked category
// already selected (destination is left for the customer). Pages without a
// booking context keep the informational card. Supply is real (active
// vehicle_categories only), so an empty grid renders nothing.
// ============================================================

/** The results URL for one category: place pickup + selected cab class. */
function categoryHref(v: LandingVehicle, booking: FareTableBooking): string {
  const params = new URLSearchParams({
    city_id: String(booking.cityId),
    pickup: booking.pickup,
    trip_type: "LOCAL",
    distance_km: String(booking.distanceKm ?? 10),
    category_id: String(v.id),
  });
  if (booking.lat != null) params.set("plat", String(booking.lat));
  if (booking.lng != null) params.set("plng", String(booking.lng));
  return `/cabs/results?${params.toString()}`;
}

export default function VehicleCardGrid({
  vehicles,
  title,
  ctaLink,
  booking,
  bookableIds,
}: {
  vehicles: LandingVehicle[];
  title?: string | null;
  ctaLink?: string | null;
  /** Present on city/place pages, where the fare table also deep-links. */
  booking?: FareTableBooking | null;
  /** Categories the city's published card actually prices. A category with
   *  no fare cannot fill a results page, so its card stays informational. */
  bookableIds?: number[];
}) {
  if (!vehicles.length) return null;
  const label = (v: LandingVehicle) => enumLabel(v.category_name);

  return (
    <Section bg="muted" pad="md">
      <Container size="xl">
        <SectionHeader
          eyebrow="Fleet"
          title={title ?? "Choose your vehicle"}
          subtitle={
            booking
              ? "Pick a category to open its fare for this city — priced from the same rate card the booking flow charges."
              : "Every category below is bookable on WayTero in this city."
          }
        />
        <MotionStagger className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {vehicles.map((v) => {
            const bookable = !bookableIds || bookableIds.includes(v.id);
            const href = booking && bookable ? categoryHref(v, booking) : null;
            const card = (
              <>
                {/* Matches the 1200×675 hero the admin crops in Settings →
                    Vehicle Categories, so the photo is not clipped. */}
                <div className="relative aspect-[16/9] overflow-hidden bg-gradient-to-br from-accent-100 via-accent-50 to-primary-50">
                  {v.image_url ? (
                    <Image
                      src={v.image_url}
                      alt={label(v)}
                      fill
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                      className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  ) : v.icon_url ? (
                    <Image
                      src={v.icon_url}
                      alt={label(v)}
                      fill
                      sizes="120px"
                      className="absolute inset-0 m-auto h-20 w-20 object-contain"
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Users className="h-12 w-12 text-accent-300" />
                    </div>
                  )}
                </div>
                <div className="flex flex-1 flex-col p-5">
                  {/* Category name stays its own link to the fleet page; the
                      whole-card overlay below still opens the booking results. */}
                  <h3 className="text-base font-bold text-ink transition-colors group-hover:text-primary-600">
                    <Link
                      href={`/cabs/cars/category/${categorySlug(label(v))}`}
                      className="relative z-10 hover:text-primary-700 hover:underline"
                    >
                      {label(v)}
                    </Link>
                  </h3>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-4">
                    {v.seating_capacity ? (
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5" /> {v.seating_capacity} seats
                      </span>
                    ) : null}
                    {v.luggage_capacity ? (
                      <span className="inline-flex items-center gap-1">
                        <Briefcase className="h-3.5 w-3.5" /> {v.luggage_capacity} bags
                      </span>
                    ) : null}
                    {href ? (
                      <span className="ml-auto inline-flex items-center gap-1 font-bold text-primary-600">
                        Book <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    ) : booking ? (
                      <span className="ml-auto text-[11px] font-medium text-ink-4">
                        Not priced here
                      </span>
                    ) : null}
                  </div>
                </div>
              </>
            );
            const shell =
              "group flex h-full flex-col overflow-hidden rounded-2xl border border-ink-7 bg-white transition-all hover:-translate-y-1 hover:border-primary-200 hover:shadow-wt-lg";

            return (
              <MotionStaggerItem key={v.id} className="h-full">
                <div className={`${shell} relative`}>
                  {href && (
                    <Link
                      href={href}
                      aria-label={`Book ${label(v)}`}
                      className="absolute inset-0 z-0"
                    />
                  )}
                  {card}
                </div>
              </MotionStaggerItem>
            );
          })}
        </MotionStagger>
        {ctaLink && (
          <div className="mt-8 text-center">
            <Link
              href={ctaLink}
              className="inline-flex items-center gap-2 rounded-xl bg-primary-600 px-6 py-3 text-sm font-bold text-white shadow-wt-primary transition-all hover:-translate-y-0.5 hover:bg-primary-700"
            >
              Book a cab <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        )}
      </Container>
    </Section>
  );
}
