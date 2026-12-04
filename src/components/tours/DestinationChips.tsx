"use client";

// ============================================================
// Tour destination chips
//
// The package's `destination` used to be one inert string
// ("Bhubaneswar – Puri – Konark"). Each linked destination (migration 0119)
// is now a chip: hovering opens a small card with the place's cover image and
// summary, and the whole chip is a link to /destinations/[slug].
//
// Hover-only disclosure is deliberate — the chip itself is the click target,
// so touch devices navigate immediately instead of needing a first tap.
// ============================================================

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, MapPin, Route } from "lucide-react";

export interface TourDestinationChip {
  slug: string;
  name: string;
  kind: string;
  cover_image_url: string | null;
  cover_image_alt: string;
  summary: string | null;
  distance_from_bhubaneswar_km: number | null;
}

export default function DestinationChips({
  destinations,
  fallback,
  tone = "dark",
}: {
  destinations?: TourDestinationChip[] | null;
  /** The legacy free-text destination, shown when nothing is linked yet. */
  fallback?: string | null;
  tone?: "dark" | "light";
}) {
  if (!destinations || destinations.length === 0) {
    if (!fallback) return null;
    return (
      <span className="inline-flex items-center gap-2">
        <MapPin className="h-4 w-4 text-accent-300" />
        {fallback}
      </span>
    );
  }

  const chip =
    tone === "dark"
      ? "border-white/25 bg-white/10 text-white hover:border-white/50 hover:bg-white/20"
      : "border-ink-7 bg-white text-ink hover:border-primary-300 hover:text-primary-700";

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <MapPin className="h-4 w-4 text-accent-300" />
      {destinations.map((d) => (
        <Link
          key={d.slug}
          href={`/destinations/${d.slug}`}
          className={`group relative inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold backdrop-blur transition-colors ${chip}`}
        >
          {d.name}
          <ArrowRight className="h-3 w-3 opacity-60 transition-transform group-hover:translate-x-0.5" />

          {/* Hover card — image, short description, distance. */}
          <span
            role="presentation"
            className="pointer-events-none invisible absolute left-0 top-full z-40 mt-2 w-72 overflow-hidden rounded-2xl border border-ink-7 bg-white text-left opacity-0 shadow-wt-xl transition-all duration-200 group-hover:visible group-hover:opacity-100"
          >
            <span className="relative block aspect-[16/9] bg-gradient-to-br from-primary-100 to-accent-100">
              {d.cover_image_url && (
                <Image
                  src={d.cover_image_url}
                  alt={d.cover_image_alt}
                  width={576}
                  height={324}
                  sizes="288px"
                  className="absolute inset-0 h-full w-full object-cover"
                />
              )}
            </span>
            <span className="block p-3.5">
              <span className="block text-sm font-extrabold text-ink">{d.name}</span>
              {d.distance_from_bhubaneswar_km != null && (
                <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-ink-4">
                  <Route className="h-3 w-3 text-primary-600" />
                  {d.distance_from_bhubaneswar_km} km from Bhubaneswar
                </span>
              )}
              {d.summary && (
                <span className="mt-1.5 line-clamp-3 block text-[11px] leading-relaxed text-ink-3">
                  {d.summary}
                </span>
              )}
              <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-extrabold text-primary-700">
                Explore {d.name.split(" ")[0]} <ArrowRight className="h-3 w-3" />
              </span>
            </span>
          </span>
        </Link>
      ))}
    </span>
  );
}
