"use client";

// ============================================================
// PlaceCabHero — the first screen of a PLACE_CABS landing page
// (railway station, airport, temple, zoo …).
//
// The generic LandingHero is built for city/state pages: a soft gradient
// and an "at a glance" stat card. A place page is a booking entry point —
// the pickup is known before the visitor lands — so it gets a stronger
// treatment: the brand mesh on ink, the fleet photo, and a real cab search
// card with the place pre-filled. Choosing a date and destination here
// goes straight to /cabs/results with the fare engine's numbers.
//
// Only used when the page has no admin hero photo; a curated photo keeps
// the standard LandingHero treatment.
// ============================================================

import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Car,
  Clock,
  MapPin,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { Container, MotionFadeIn } from "@/components/ui";
import CabSearchForm from "@/components/sections/CabSearchForm";
import type { LandingBundle } from "@/lib/landingIndex";

const INR = (n: number) =>
  `₹${Math.round(n).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

const KIND_LABEL: Record<string, string> = {
  RAILWAY_STATION: "Railway station",
  AIRPORT: "Airport",
  BUS_STAND: "Bus stand",
  TEMPLE: "Temple",
  ZOO: "Zoo",
  PARK: "Park",
  MALL: "Mall",
  HOSPITAL: "Hospital",
};

export default function PlaceCabHero({ data }: { data: LandingBundle }) {
  const { hero, scope, prices, cab_fares } = data;
  const cityId = scope.city_id ?? null;
  const kind = scope.place?.kind ?? "";
  const fleetImage =
    cab_fares.find((f) => f.image_url)?.image_url ??
    data.vehicles.find((v) => v.image_url)?.image_url ??
    null;
  const fleetCount = prices.vehicle_count ?? data.vehicles.length;
  const lowFare = prices.cab_from;

  return (
    <section className="relative isolate overflow-hidden bg-mesh-ink">
      {/* Faint grid so the ink surface reads as a designed panel, not a flat
          colour; the mesh itself comes from bg-mesh-ink. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.6) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />

      <Container
        size="xl"
        className="relative z-10 pb-10 pt-10 sm:pt-12 lg:pb-14 lg:pt-14"
      >
        <div className="grid items-center gap-9 lg:grid-cols-12 lg:gap-10">
          {/* Copy */}
          <div className="lg:col-span-7">
            {hero.eyebrow && (
              <MotionFadeIn>
                <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-white backdrop-blur">
                  <MapPin className="h-3.5 w-3.5" />
                  {hero.eyebrow}
                </span>
              </MotionFadeIn>
            )}

            <MotionFadeIn delay={0.06}>
              <h1 className="mt-4 text-[1.9rem] font-extrabold leading-[1.1] tracking-tight text-white sm:text-4xl lg:text-[2.75rem] xl:text-[3.1rem]">
                {hero.headline}
              </h1>
            </MotionFadeIn>

            {hero.subheadline && (
              <MotionFadeIn delay={0.12}>
                <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-white/75 sm:text-base">
                  {hero.subheadline}
                </p>
              </MotionFadeIn>
            )}

            <MotionFadeIn delay={0.18}>
              <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[12.5px] font-semibold text-white/80">
                <li className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-primary-300" />
                  Verified drivers
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <Wallet className="h-4 w-4 text-primary-300" />
                  Upfront, fixed fares
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-primary-300" />
                  Pickup timed to your arrival
                </li>
              </ul>
            </MotionFadeIn>

            <MotionFadeIn delay={0.24}>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <a
                  href="#cab-fares"
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-bold text-ink shadow-wt transition-all hover:-translate-y-0.5 hover:bg-white/90"
                >
                  See cab fares <ArrowRight className="h-4 w-4" />
                </a>
                {cityId && (
                  <Link
                    href={`/cabs?city_id=${cityId}`}
                    className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-6 py-3 text-sm font-bold text-white transition-all hover:-translate-y-0.5 hover:bg-white/10"
                  >
                    <Car className="h-4 w-4" /> All cab types
                  </Link>
                )}
              </div>
            </MotionFadeIn>
          </div>

          {/* Fleet visual + starting fare */}
          <div className="lg:col-span-5">
            <MotionFadeIn delay={0.18}>
              <div className="relative overflow-hidden rounded-3xl border border-white/15 bg-white/5 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.9)]">
                <div className="relative aspect-[16/10]">
                  {fleetImage ? (
                    <Image
                      src={fleetImage}
                      alt={`Cabs available at ${scope.display_name}`}
                      fill
                      priority
                      sizes="(max-width: 1024px) 100vw, 440px"
                      className="object-cover"
                    />
                  ) : (
                    <div className="grid h-full place-items-center bg-ink-800">
                      <Car className="h-16 w-16 text-white/30" strokeWidth={1.2} />
                    </div>
                  )}
                  <div
                    aria-hidden
                    className="absolute inset-0 bg-gradient-to-t from-[#0B1B3B] via-[#0B1B3B]/35 to-transparent"
                  />
                  <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wider text-white backdrop-blur">
                    <MapPin className="h-3 w-3" />
                    {KIND_LABEL[kind] ?? "Pickup point"}
                  </span>
                </div>

                <div className="flex items-end justify-between gap-3 px-4 pb-4 pt-1">
                  <div>
                    <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/60">
                      Cab packages from
                    </p>
                    <p className="mt-0.5 text-2xl font-extrabold text-white">
                      {lowFare != null ? INR(lowFare) : "Live fares"}
                    </p>
                  </div>
                  <p className="text-right text-[11px] leading-snug text-white/65">
                    {fleetCount} vehicle
                    {fleetCount === 1 ? "" : "s"}
                    <br />
                    on the published card
                  </p>
                </div>
              </div>
            </MotionFadeIn>
          </div>
        </div>

        {/* Search card — the booking entry point, pre-filled with the place */}
        <MotionFadeIn delay={0.24}>
          <div className="mt-8 rounded-3xl bg-white p-4 text-ink shadow-[0_30px_80px_-30px_rgba(0,0,0,0.55)] sm:p-5 lg:mt-10">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
              <p className="text-sm font-extrabold tracking-tight text-ink">
                Book your ride
              </p>
              <p className="text-[11px] text-ink-4">
                Pickup pre-filled at {scope.display_name}
              </p>
            </div>
            <CabSearchForm
              variant="hero"
              initialTripType="LOCAL"
              initialPickup={{
                label: scope.display_name,
                lat: scope.latitude,
                lng: scope.longitude,
                city_id: scope.city_id,
                city_name: scope.city_name,
              }}
            />
          </div>
        </MotionFadeIn>
      </Container>
    </section>
  );
}
