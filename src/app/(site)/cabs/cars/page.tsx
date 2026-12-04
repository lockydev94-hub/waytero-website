import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Car, Users } from "lucide-react";

import { Container, Section, Breadcrumb } from "@/components/ui";
import JsonLd, {
  breadcrumbList,
  itemList,
  webPageSchema,
} from "@/components/sections/JsonLd";
import { fetchCabCities, pickCabCity } from "@/lib/cabCity";
import { buildFleet, type FleetCategory } from "@/lib/cabFleet";
import { fetchCabPriceList, inr, type CabPriceList } from "@/lib/cabPrices";
import { citySlug } from "@/lib/citySlug";
import { toMetadata } from "@/services/seoService";
import { getAvailability, serviceVisible } from "@/lib/availability";

// ============================================================
// /cabs/cars — the fleet hub, grouped by vehicle category.
//
// One row per category the rate card prices, each listing the actual cars in
// it. This is the crawl path between the city cab page and a car's own page,
// and the page a visitor lands on when they want "which car should I book".
// ============================================================

export const revalidate = 900;

async function loadFleet(): Promise<{
  cityName: string;
  cityId: number;
  fleet: FleetCategory[];
} | null> {
  const cities = await fetchCabCities();
  const city = pickCabCity(cities);
  if (!city) return null;
  const list: CabPriceList | null = await fetchCabPriceList(city.id);
  if (!list) return null;
  return { cityName: list.city_name, cityId: list.city_id, fleet: buildFleet(list) };
}

export async function generateMetadata(): Promise<Metadata> {
  const data = await loadFleet();
  const city = data?.cityName ?? "Bhubaneswar";
  const cheapest = data?.fleet.find((c) => c.fare_from != null)?.fare_from;
  return toMetadata(
    {
      title: `Cab Cars in ${city} — Fleet, Seats & Rates${cheapest ? ` from ${inr(cheapest)}` : ""}`,
      description: `Every car WayTero runs in ${city}, grouped by category — sedans, MUVs, SUVs, tempo travellers and buses — with seats, luggage and the published starting fare for each.`,
      keywords: [
        `cab cars ${city}`,
        `car list ${city}`,
        `sedan cab ${city}`,
        `SUV cab ${city}`,
        `tempo traveller ${city}`,
        `cab rates ${city}`,
      ],
    },
    "/cabs/cars",
  );
}

export default async function CabFleetPage() {
  const av = await getAvailability();
  if (!serviceVisible(av, "CAB")) notFound();

  const data = await loadFleet();
  if (!data || data.fleet.length === 0) notFound();
  const { cityName, fleet } = data;

  return (
    <>
      <JsonLd
        data={breadcrumbList([
          { name: "Home", path: "/" },
          { name: "Cabs", path: "/cabs" },
          { name: "Cars", path: "/cabs/cars" },
        ])}
      />
      <JsonLd
        data={webPageSchema({
          name: `Cab cars in ${cityName}`,
          description: `The ${cityName} cab fleet by category, with seats and published starting fares.`,
          path: "/cabs/cars",
          type: "CollectionPage",
        })}
      />
      <JsonLd
        data={itemList(
          `Cab categories in ${cityName}`,
          fleet.map((c) => ({
            name: `${c.name} cabs`,
            path: `/cabs/cars/category/${c.slug}`,
          })),
        )}
      />

      <Section className="pt-6">
        <Container>
          <Breadcrumb
            items={[
              { label: "Home", href: "/" },
              { label: "Cabs", href: "/cabs" },
              { label: "Cars" },
            ]}
          />

          <div className="mt-6 max-w-3xl">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-primary-700">
              {cityName} fleet
            </p>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
              Cab cars in {cityName} — every category and rate
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-ink-3">
              The rate card prices a class; these are the actual cars inside it.
              Open any car for its own fare table, seats, luggage and booking
              link — every figure is the published card checkout charges from.
            </p>
          </div>

          <div className="mt-8 space-y-8">
            {fleet.map((category) => (
              <div
                key={category.id}
                className="overflow-hidden rounded-2xl border border-ink-7 bg-white"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-7 bg-ink-9/60 px-5 py-4">
                  <div className="flex items-center gap-3">
                    {category.icon_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={category.icon_url}
                        alt=""
                        className="h-8 w-8 object-contain"
                      />
                    ) : (
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-primary-600">
                        <Car className="h-4 w-4" />
                      </span>
                    )}
                    <div>
                      <h2 className="text-base font-extrabold text-ink">
                        <Link
                          href={`/cabs/cars/category/${category.slug}`}
                          className="hover:text-primary-700"
                        >
                          {category.name} cabs in {cityName}
                        </Link>
                      </h2>
                      <p className="text-xs text-ink-4">
                        {category.seats
                          ? `up to ${category.seats} seats`
                          : "Seats on request"}
                        {category.fare_from != null
                          ? ` · from ${inr(category.fare_from)}`
                          : ""}
                        {` · ${category.cars.length || category.classes.length} option${(category.cars.length || category.classes.length) === 1 ? "" : "s"}`}
                      </p>
                    </div>
                  </div>
                  <Link
                    href={`/cabs/cars/category/${category.slug}`}
                    className="inline-flex items-center gap-1 text-xs font-bold text-primary-700 hover:text-primary-800"
                  >
                    Category page <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                {category.cars.length > 0 ? (
                  <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
                    {category.cars.map(({ model, from }) => (
                      <Link
                        key={model.id}
                        href={`/cabs/cars/${model.slug}`}
                        className="group flex items-center gap-3 rounded-xl border border-ink-7 p-3 transition-colors hover:border-primary-300"
                      >
                        <div className="h-14 w-20 shrink-0 overflow-hidden rounded-lg bg-ink-9">
                          {model.image_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={model.image_url}
                              alt={model.name}
                              className="h-14 w-20 object-cover"
                            />
                          ) : category.image_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={category.image_url}
                              alt={model.name}
                              className="h-14 w-20 object-cover opacity-80"
                            />
                          ) : (
                            <div className="flex h-14 w-20 items-center justify-center text-[10px] text-ink-4">
                              {category.name}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-ink group-hover:text-primary-700">
                            {model.name}
                          </p>
                          <p className="mt-0.5 flex items-center gap-2 text-xs text-ink-4">
                            <span className="inline-flex items-center gap-1">
                              <Users className="h-3 w-3" />
                              {model.seating_capacity ?? category.seats ?? "—"}
                            </span>
                            {from != null && <span>from {inr(from)}</span>}
                          </p>
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="p-5">
                    <Link
                      href={`/cabs/cars/category/${category.slug}`}
                      className="text-sm font-semibold text-primary-700"
                    >
                      See {category.name} fares →
                    </Link>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="mt-10 flex flex-wrap gap-2 text-xs">
            {[
              { href: "/cabs", label: "Book a cab" },
              { href: "/cabs/prices", label: "Cab price list" },
              { href: "/cabs/routes", label: "Outstation routes" },
              { href: `/cabs/prices/${citySlug(cityName)}`, label: `${cityName} rates` },
            ].map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-full border border-ink-7 bg-white px-3 py-1.5 font-semibold text-ink-2 hover:border-primary-300 hover:text-primary-700"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </Container>
      </Section>
    </>
  );
}
