import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { ArrowRight, Clock3, Compass, MapPin, Route } from "lucide-react";
import { Breadcrumb, Container, Section } from "@/components/ui";
import JsonLd, {
  breadcrumbList,
  itemList,
  webPageSchema,
} from "@/components/sections/JsonLd";
import { BRAND } from "@/lib/brand";
import { toMetadata } from "@/services/seoService";
import {
  driveTime,
  getDestinations,
  kindLabel,
} from "@/services/destinationService";

// ============================================================
// /destinations — every place WayTero drives to from Bhubaneswar.
//
// A destination is not a city we sell cabs in (owner rule): it is a place we
// drive to, with its own page, its own fare quote and the tour packages that
// cover it. This index is the crawlable hub above those pages.
// ============================================================

export const revalidate = 300;

const PATH = "/destinations";

export async function generateMetadata(): Promise<Metadata> {
  const destinations = await getDestinations();
  const city = BRAND.primaryCity;
  return toMetadata(
    {
      title: `Destinations from ${city} — Cabs & Tours`,
      description: `Places WayTero drives to from ${city}: Puri, Konark, Chilika, Bhitarkanika, Daringbadi and more — each with distance, a live cab fare and the tour packages that cover it.`,
      keywords: [
        `destinations from ${city}`,
        `${city} outstation destinations`,
        "odisha destinations",
        "odisha tour destinations",
      ],
    },
    PATH,
    destinations.length === 0 ? { robots: { index: false, follow: true } } : undefined,
  );
}

export default async function DestinationsPage() {
  const destinations = await getDestinations();
  if (destinations.length === 0) notFound();

  const city = BRAND.primaryCity;
  const description = `Places WayTero drives to from ${city} — beaches, temples, lagoons, mangroves and hill towns, each with its distance and a live cab fare.`;

  return (
    <>
      <JsonLd
        data={webPageSchema({
          name: `Destinations from ${city}`,
          description,
          path: PATH,
          type: "CollectionPage",
        })}
      />
      <JsonLd
        data={itemList(
          `Destinations from ${city}`,
          destinations.map((d) => ({
            name: d.name,
            path: `/destinations/${d.slug}`,
          })),
        )}
      />
      <JsonLd
        data={breadcrumbList([
          { name: "Home", path: "/" },
          { name: "Destinations", path: PATH },
        ])}
      />

      <Section bg="white" pad="lg" className="bg-gradient-to-b from-accent-50/60 via-white to-white">
        <Container size="lg">
          <Breadcrumb className="mb-4" items={[{ label: "Destinations" }]} />
          <span className="inline-flex items-center gap-2 rounded-full border border-accent-100 bg-accent-50 px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.14em] text-accent-700">
            <Compass className="h-3.5 w-3.5" /> {destinations.length} destinations
          </span>
          <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-ink sm:text-5xl">
            Where we drive from <span className="text-primary-600">{city}</span>
          </h1>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink-3">
            Every place below has its own page: what to see, the best time to go, how far
            it is from {city}, the live outstation fare and the tour packages that cover
            it. Pick one and the cab, the self-drive car and the tour are all one step away.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link
              href="/cabs"
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-primary-500 via-primary-600 to-primary-800 px-6 py-3.5 text-sm font-bold text-white shadow-wt-primary transition-all hover:-translate-y-0.5"
            >
              Book a cab <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/tours"
              className="inline-flex items-center gap-2 rounded-xl border border-ink-7 bg-white px-6 py-3.5 text-sm font-bold text-ink-2 transition-all hover:border-primary-300 hover:text-primary-700"
            >
              Browse tour packages
            </Link>
          </div>
        </Container>
      </Section>

      <Section bg="white" pad="md">
        <Container size="wide">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {destinations.map((d) => (
              <Link
                key={d.slug}
                href={`/destinations/${d.slug}`}
                className="group relative flex flex-col overflow-hidden rounded-3xl border border-ink-7 bg-white transition-all duration-500 ease-[var(--ease-wt)] hover:-translate-y-1 hover:border-primary-300 hover:shadow-wt-xl"
              >
                <div className="relative aspect-[3/2] overflow-hidden bg-gradient-to-br from-primary-50 to-accent-50">
                  {d.cover_image_url ? (
                    <Image
                      src={d.cover_image_url}
                      alt={d.cover_image_alt}
                      width={600}
                      height={400}
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                      className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                    />
                  ) : (
                    <div className="absolute inset-0 grid place-items-center">
                      <MapPin className="h-10 w-10 text-primary-300" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-ink-900/70 via-transparent to-transparent" />
                  <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-primary-700 backdrop-blur">
                    {kindLabel(d.kind)}
                  </span>
                  {d.tour_count > 0 && (
                    <span className="absolute right-3 top-3 rounded-full bg-ink-900/70 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur">
                      {d.tour_count} tour{d.tour_count === 1 ? "" : "s"}
                    </span>
                  )}
                  <div className="absolute inset-x-0 bottom-0 p-4 text-white">
                    <h2 className="text-xl font-extrabold tracking-tight">{d.name}</h2>
                    {d.tagline && (
                      <p className="mt-0.5 line-clamp-1 text-xs text-white/80">{d.tagline}</p>
                    )}
                  </div>
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <p className="line-clamp-2 text-sm leading-relaxed text-ink-3">
                    {d.summary}
                  </p>
                  <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-3 text-[11px] font-semibold text-ink-4">
                    {d.distance_from_bhubaneswar_km != null && (
                      <span className="inline-flex items-center gap-1">
                        <Route className="h-3.5 w-3.5 text-primary-600" />
                        {d.distance_from_bhubaneswar_km} km from {city}
                      </span>
                    )}
                    {driveTime(d.drive_time_minutes) && (
                      <span className="inline-flex items-center gap-1">
                        <Clock3 className="h-3.5 w-3.5 text-primary-600" />
                        {driveTime(d.drive_time_minutes)}
                      </span>
                    )}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </Container>
      </Section>
    </>
  );
}
