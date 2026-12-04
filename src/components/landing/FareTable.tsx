"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Container, Section, SectionHeader, MotionFadeIn } from "@/components/ui";
import { INR, enumLabel } from "./format";
import type { LandingFareRow } from "@/lib/landingIndex";
import { categorySlug } from "@/lib/cabFleet";

// ============================================================
// FareTable — the cab fare matrix, priced from the city's rental
// rate card.
//
// A row is a package, not a per-km estimate: "Local · 8h/80km ·
// ₹2,200" is a price the booking flow charges, where a 10 km
// per-km sample used to quote a fare no search ever returned. That
// is also why every row keeps its `source`: a class priced by the
// platform card rather than the city's own sheet says so.
//
// Responsive contract:
//  <640      stacked cards (name+seats, package line, right-aligned price)
//  640-1023  real <table>, 4 of 5 columns
//  ≥1024     all 5 columns
// ============================================================

const RENTAL_LABEL: Record<string, string> = {
  LOCAL: "Local",
  OUTSTATION: "Outstation",
  DAILY: "Daily",
};

function packageLabel(r: LandingFareRow): string {
  const kind = RENTAL_LABEL[r.rental_type] ?? enumLabel(r.rental_type);
  const window = `${r.included_hours}h / ${r.included_km}km`;
  return r.rental_type === "DAILY" ? `${kind} · ${window} per day` : `${kind} · ${window}`;
}

/** Where a clicked cab should open, when this page knows its own pickup.
 *  Place/city landing pages fill this in so a row is a booking entry point,
 *  not a dead price; the results page then prices the chosen class. */
export interface FareTableBooking {
  cityId: number;
  pickup: string;
  lat?: number | null;
  lng?: number | null;
  /** Distance used until the customer names a destination. */
  distanceKm?: number | null;
}

const TRIP_FOR_RENTAL: Record<string, string> = {
  LOCAL: "LOCAL",
  OUTSTATION: "OUTSTATION",
  DAILY: "DAILY",
};

const DEFAULT_KM: Record<string, number> = {
  LOCAL: 10,
  OUTSTATION: 30,
  DAILY: 100,
};

function resultsHref(r: LandingFareRow, booking: FareTableBooking): string {
  const trip = TRIP_FOR_RENTAL[r.rental_type] ?? "LOCAL";
  const distance = booking.distanceKm ?? DEFAULT_KM[trip] ?? 10;
  const params = new URLSearchParams({
    city_id: String(booking.cityId),
    pickup: booking.pickup,
    trip_type: trip,
    distance_km: String(distance),
    category_id: String(r.vehicle_category_id),
  });
  if (booking.lat != null) params.set("plat", String(booking.lat));
  if (booking.lng != null) params.set("plng", String(booking.lng));
  return `/cabs/results?${params.toString()}`;
}

export default function FareTable({
  rows,
  title,
  gst,
  booking,
}: {
  rows: LandingFareRow[];
  title?: string | null;
  gst: { enabled: boolean; rate_pct: number };
  booking?: FareTableBooking | null;
}) {
  const router = useRouter();
  // A row without a rental type is not a package — render nothing rather than
  // crash the page on a stale payload from before the card pricing switch.
  const packages = rows.filter((r) => r && r.rental_type);
  if (!packages.length) return null;
  const anyPlatform = packages.some((r) => r.source === "PLATFORM");

  return (
    <Section bg="white" pad="md" id="cab-fares">
      <Container size="xl">
        <SectionHeader
          eyebrow="Transparent pricing"
          title={title ?? "Cab fares in this city"}
          subtitle={`Fixed packages with the driver's hours and kilometres included.${
            gst.enabled
              ? ` ${
                  gst.rate_pct != null
                    ? `GST of ${gst.rate_pct}% is added at checkout.`
                    : "GST is added at checkout."
                }`
              : ""
          }`}
        />

        {/* Mobile — stacked cards */}
        <div className="mt-6 grid gap-3 sm:hidden">
          {packages.map((r, i) => {
            const card = (
              <>
                <div className="flex items-baseline justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-ink">
                      {/* Category name → its fleet page. The card itself still
                          opens the fare results for this class. */}
                      <Link
                        href={`/cabs/cars/category/${categorySlug(enumLabel(r.vehicle_category))}`}
                        className="relative z-10 hover:text-primary-700 hover:underline"
                      >
                        {r.vehicle_label || enumLabel(r.vehicle_category)}
                      </Link>
                      {r.source === "PLATFORM" ? "*" : ""}
                      {r.seats ? (
                        <span className="ml-1.5 font-medium text-ink-4">
                          · {r.seats} seats
                        </span>
                      ) : null}
                    </div>
                    <div className="text-xs text-ink-4">{packageLabel(r)}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-base font-extrabold text-primary-600">
                      {INR(r.estimated_total)}
                    </div>
                    <div className="text-[10px] uppercase tracking-wide text-ink-4">
                      per package
                    </div>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-ink-4">
                  <span className="min-w-0">
                    {INR(r.extra_km_rate)}/km and {INR(r.extra_hour_rate)}/h beyond
                    the package
                  </span>
                  {booking && (
                    <span className="inline-flex shrink-0 items-center gap-1 font-bold text-primary-700">
                      Book <ArrowRight className="h-3 w-3" />
                    </span>
                  )}
                </div>
              </>
            );
            return (
              <div
                key={i}
                className="relative min-w-0 rounded-2xl border border-ink-7 bg-white p-4 shadow-wt-sm transition-colors hover:border-primary-300"
              >
                {card}
                {booking && (
                  <Link
                    href={resultsHref(r, booking)}
                    aria-label={`Book ${r.vehicle_label || enumLabel(r.vehicle_category)}`}
                    className="absolute inset-0 z-0"
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* sm+ — real table */}
        <MotionFadeIn className="mt-6 hidden overflow-hidden rounded-2xl border border-ink-7 sm:block">
          <table className="w-full text-left text-sm">
            <thead className="bg-ink-1 text-xs uppercase tracking-wide text-ink-4">
              <tr>
                <th className="px-4 py-3 font-bold">Vehicle</th>
                <th className="px-4 py-3 font-bold">Package</th>
                <th className="hidden px-4 py-3 font-bold lg:table-cell">
                  Extra km
                </th>
                <th className="hidden px-4 py-3 font-bold lg:table-cell">
                  Extra hour
                </th>
                <th className="px-4 py-3 text-right font-bold">Price</th>
              </tr>
            </thead>
            <tbody>
              {packages.map((r, i) => {
                const href = booking ? resultsHref(r, booking) : null;
                const name = r.vehicle_label || enumLabel(r.vehicle_category);
                return (
                  <tr
                    key={i}
                    onClick={
                      href
                        ? (e) => {
                            // The name cell is a real link (keyboard, new tab);
                            // let it handle its own clicks.
                            if ((e.target as Element).closest("a")) return;
                            router.push(href);
                          }
                        : undefined
                    }
                    className={`border-t border-ink-7 transition-colors hover:bg-primary-1/50 ${
                      href ? "cursor-pointer" : ""
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="font-bold text-ink">
                        <Link
                          href={`/cabs/cars/category/${categorySlug(enumLabel(r.vehicle_category))}`}
                          onClick={(e) => e.stopPropagation()}
                          className="hover:text-primary-700 hover:underline"
                        >
                          {name}
                          {r.source === "PLATFORM" ? "*" : ""}
                        </Link>
                      </div>
                      {r.seats ? (
                        <div className="text-xs text-ink-4">{r.seats} seats</div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-ink-3">{packageLabel(r)}</td>
                    <td className="hidden px-4 py-3 text-ink-3 lg:table-cell">
                      {INR(r.extra_km_rate)}/km
                    </td>
                    <td className="hidden px-4 py-3 text-ink-3 lg:table-cell">
                      {INR(r.extra_hour_rate)}/h
                    </td>
                    <td className="px-4 py-3 text-right font-extrabold text-primary-600">
                      <span className="inline-flex items-center gap-1.5">
                        {href && (
                          <ArrowRight className="h-3.5 w-3.5 text-primary-400" />
                        )}
                        {INR(r.estimated_total)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </MotionFadeIn>

        {anyPlatform && (
          <p className="mt-3 text-xs text-ink-4">
            Rows marked with an asterisk (*) follow WayTero&rsquo;s
            platform-standard rate card — this city has no custom card for that
            vehicle yet.
          </p>
        )}
      </Container>
    </Section>
  );
}
