import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Check, Users } from "lucide-react";

import { Container, Section, Breadcrumb } from "@/components/ui";
import JsonLd, {
  breadcrumbList,
  faqPageSchema,
  itemList,
  serviceSchema,
  webPageSchema,
} from "@/components/sections/JsonLd";
import CabRateTable from "@/components/sections/CabRateTable";
import GuestReviews from "@/components/sections/GuestReviews";
import PageFaq, { type FaqItem } from "@/components/sections/PageFaq";
import { fetchCabCities, pickCabCity } from "@/lib/cabCity";
import {
  buildFleet,
  categoryLabel,
  categorySlug,
  fetchCabReviews,
  fetchFareMatrix,
  fetchVehicleCategories,
  type FleetCategory,
  type FleetPerKmRow,
} from "@/lib/cabFleet";
import { fetchCabPriceList, inr, type CabPriceList } from "@/lib/cabPrices";
import { fetchTaxConfig } from "@/lib/taxConfig.server";
import { citySlug } from "@/lib/citySlug";
import { toMetadata } from "@/services/seoService";
import { getAvailability, serviceVisible } from "@/lib/availability";

// ============================================================
// /cabs/cars/category/{category} — one vehicle category's landing page.
//
// The category is derived from the live price list, not a hand-kept list:
// a category the card prices gets a page, a new category gets one from the
// same class data without a deploy. Fares are the class packages, so this
// page is also the clean link target for "sedan cab in Bhubaneswar" searches.
// ============================================================

export const dynamicParams = true;
export const revalidate = 900;

const TRIP_LABEL: Record<string, string> = {
  LOCAL: "Local (hourly)",
  AIRPORT: "Airport transfer",
  OUTSTATION: "Outstation",
  ONE_WAY: "One-way drop",
  ROUND_TRIP: "Round trip",
  DAILY: "Cab rent (per day)",
};

async function loadCategory(slug: string): Promise<{
  cityName: string;
  cityId: number;
  category: FleetCategory;
  fleet: FleetCategory[];
  perKm: FleetPerKmRow[];
} | null> {
  const cities = await fetchCabCities();
  const city = pickCabCity(cities);
  if (!city) return null;
  const [list, categories] = await Promise.all([
    fetchCabPriceList(city.id),
    fetchVehicleCategories(),
  ]);
  if (!list) return null;

  const fleet = buildFleet(list);
  let category = fleet.find((c) => c.slug === slug) ?? null;
  let perKm: FleetPerKmRow[] = [];

  if (!category) {
    // Not on the rate card: the category is still bookable per kilometre.
    // Give it a page from the fare engine rather than 404 the link that the
    // results page, fare tables and fleet cards point at.
    const match = categories.find(
      (c) => categorySlug(c.category_name) === slug,
    );
    if (!match) return null;
    const rows = await fetchFareMatrix(list.city_id);
    perKm = rows.filter((r) => r.vehicle_category_id === match.id);
    if (perKm.length === 0) return null;
    category = {
      id: match.id,
      name: categoryLabel(match.category_name),
      slug,
      seats: match.seating_capacity ?? null,
      image_url: match.image_url ?? null,
      icon_url: match.icon_url ?? null,
      classes: [],
      cars: [],
      fare_from: Math.min(...perKm.map((r) => Number(r.estimated_total))),
    };
  }

  // Every active category now has a page, so the "other categories" rail and
  // every outbound link on this page resolve instead of 404ing.
  for (const vc of categories) {
    const s = categorySlug(vc.category_name);
    if (!fleet.some((c) => c.slug === s)) {
      fleet.push({
        id: vc.id,
        name: categoryLabel(vc.category_name),
        slug: s,
        seats: vc.seating_capacity ?? null,
        image_url: vc.image_url ?? null,
        icon_url: vc.icon_url ?? null,
        classes: [],
        cars: [],
        fare_from: null,
      });
    }
  }

  return {
    cityName: list.city_name,
    cityId: list.city_id,
    category,
    fleet,
    perKm,
  };
}

export async function generateStaticParams() {
  const cities = await fetchCabCities();
  const city = pickCabCity(cities);
  if (!city) return [];
  const [list, categories] = await Promise.all([
    fetchCabPriceList(city.id),
    fetchVehicleCategories(),
  ]);
  if (!list) return [];
  const slugs = new Set(buildFleet(list).map((c) => c.slug));
  for (const c of categories) slugs.add(categorySlug(c.category_name));
  return Array.from(slugs).map((category) => ({ category }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ category: string }>;
}): Promise<Metadata> {
  const { category: slug } = await params;
  const data = await loadCategory(slug);
  if (!data) return {};
  const { category, cityName, fleet } = data;
  const price =
    category.fare_from != null ? inr(category.fare_from) : null;
  const seats = category.seats ? `${category.seats}-seater ` : "";
  const carNames = category.cars.slice(0, 4).map((c) => c.model.name);
  const cardPriced = category.classes.length > 0;
  return toMetadata(
    {
      title: `${category.name} Cab in ${cityName}${price ? ` from ${price}` : ""}`,
      description: `Book a ${seats}${category.name.toLowerCase()} cab in ${cityName}${
        price ? ` from ${price}` : ""
      }. ${carNames.length ? `${carNames.join(", ")} and more — ` : ""}${
        cardPriced
          ? "published local, outstation and daily fares with a verified driver."
          : "base fare plus per-kilometre rates, with a sample quote, from a verified driver."
      }`,
      keywords: [
        `${category.name} cab ${cityName}`,
        `${category.name} taxi ${cityName}`,
        `${category.name} cab price`,
        `${category.name} car rental ${cityName}`,
        ...category.cars.map((c) => `${c.model.name} cab`),
      ],
    },
    `/cabs/cars/category/${category.slug}`,
  );
}

export default async function CabCategoryPage({
  params,
}: {
  params: Promise<{ category: string }>;
}) {
  const { category: slug } = await params;
  const data = await loadCategory(slug);
  if (!data) notFound();

  const av = await getAvailability();
  if (!serviceVisible(av, "CAB")) notFound();

  const { category, cityName, cityId, fleet, perKm } = data;
  // Published guest feedback for this category in this city, or null. The
  // rating markup is skipped entirely while the database holds none.
  const tax = await fetchTaxConfig();
  const reviews = await fetchCabReviews({
    cityId,
    categoryId: category.id,
  });
  const price =
    category.fare_from != null ? inr(category.fare_from) : null;
  const path = `/cabs/cars/category/${category.slug}`;
  const categoryClasses = category.classes;
  const cardPriced = categoryClasses.length > 0;
  const seats = category.seats;

  const faqs: FaqItem[] = [
    {
      question: `How much does a ${category.name} cab cost in ${cityName}?`,
      answer: cardPriced
        ? price
          ? `The published rate card starts at ${price} for the ${category.name} category. The exact fare depends on the product you choose — a local package bills included hours and kilometres, outstation bills the route, and Cab Rent bills per day. Every option and its included hours/kilometres is printed in the fare table above; extra use is billed at the rates beside each row.`
          : `The ${category.name} category is priced on the published rate card for ${cityName}; open any car below to see the packages and included hours/kilometres.`
        : price
          ? `The ${category.name} category is sold per kilometre: a base fare plus a per-km rate, with a minimum billed distance. The fare table above shows the base, the per-km rate and a 10 km sample that comes to ${price}; your exact quote is calculated for your route before you pay.`
          : `The ${category.name} category is quoted per kilometre in ${cityName}; the exact fare is calculated for your route before you pay.`,
    },
    {
      question: `Which cars are in the ${category.name} category?`,
      answer: category.cars.length
        ? `${category.cars.map((c) => c.model.name).join(", ")}. All of them are priced by the same ${category.name} rate class, so choosing the car does not change the fare — it changes what you travel in.`
        : cardPriced
          ? `Cars in this category are listed on this page as the operator adds them. The class itself is already priced on the ${cityName} rate card.`
          : `Cars in this category are listed on this page as the operator adds them. The category itself is already bookable at the per-kilometre rate above.`,
    },
    seats
      ? {
          question: `How many passengers fit in a ${category.name} cab?`,
          answer: `The category carries up to ${seats} passengers. Luggage space varies by car, and each car's own page lists its seats and bag capacity.`,
        }
      : {
          question: `Can I book a ${category.name} for an outstation trip?`,
          answer: `Yes. Outstation packages are quoted per trip with included kilometres and a driver allowance, and longer itineraries can be booked on the daily (Cab Rent) product. The fare table above shows every option.`,
        },
    {
      question: `Is the driver included in a ${category.name} booking?`,
      answer: `Yes. WayTero cabs are booked with a verified driver, and the package includes the driver allowance stated on the card. Fuel is included for the included kilometres; you do not rent the car out yourself.`,
    },
  ];

  return (
    <>
      <JsonLd
        data={breadcrumbList([
          { name: "Home", path: "/" },
          { name: "Cabs", path: "/cabs" },
          { name: "Cars", path: "/cabs/cars" },
          { name: category.name, path },
        ])}
      />
      <JsonLd
        data={webPageSchema({
          name: `${category.name} cabs in ${cityName}`,
          description: `${category.name} cars and published fares in ${cityName}.`,
          path,
          type: "CollectionPage",
        })}
      />
      <JsonLd
        data={serviceSchema({
          name: `${category.name} cab in ${cityName}`,
          description: `${category.name} cab hire with a verified driver in ${cityName}, priced from the published rate card.`,
          path,
          areaName: cityName,
          serviceType: `${category.name} cab hire`,
          offer:
            category.fare_from != null
              ? {
                  lowPrice: category.fare_from,
                  offerCount: Math.max(category.cars.length, 1),
                }
              : null,
          rating: reviews
            ? { value: reviews.average_rating, count: reviews.total_reviews }
            : null,
          reviews: reviews?.items ?? null,
        })}
      />
      {/* An ItemList with no items is invalid schema, not an empty list. A
          category with no cars published here simply omits it. */}
      {category.cars.length > 0 && (
        <JsonLd
          data={itemList(
            `${category.name} cars in ${cityName}`,
            category.cars.map((c) => ({
              name: c.model.name,
              path: `/cabs/cars/${c.model.slug}`,
            })),
          )}
        />
      )}
      <JsonLd data={faqPageSchema(faqs)} />

      <Section className="pt-6">
        <Container>
          <Breadcrumb
            items={[
              { label: "Home", href: "/" },
              { label: "Cabs", href: "/cabs" },
              { label: "Cars", href: "/cabs/cars" },
              { label: category.name },
            ]}
          />

          <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1.1fr_0.9fr]">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-primary-700">
                {category.name} · {cityName}
              </p>
              <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
                {category.name} cab in {cityName}
                {price ? (
                  <span className="mt-2 block text-xl font-bold text-primary-700 sm:text-2xl">
                    from {price}
                  </span>
                ) : null}
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-3">
                {category.cars.length > 0
                  ? `${category.cars.length} car${category.cars.length === 1 ? "" : "s"} in this category, all priced by the same ${category.name} rate class — pick the car you would rather travel in.`
                  : cardPriced
                    ? `This category is priced on the ${cityName} rate card. Cars are added here as the operator lists them.`
                    : `This category is sold per kilometre in ${cityName}, with a base fare and a published per-km rate.`}{" "}
                {cardPriced
                  ? "Fares below come from the published card checkout charges from."
                  : "The sample quote below uses the same fare engine the booking flow charges from."}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-ink-3">
                {seats != null && (
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="h-4 w-4 text-ink-4" /> up to {seats} seats
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Check className="h-4 w-4 text-success-600" /> Driver included
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="h-4 w-4 text-success-600" /> Upfront fare
                </span>
              </div>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href={`/cabs/results?city_id=${data.cityId}&category_id=${category.id}&trip_type=LOCAL&pickup=${encodeURIComponent(cityName)}`}
                  className="inline-flex items-center gap-2 rounded-xl bg-ink px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-ink-2"
                >
                  Book a {category.name} cab <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/cabs/cars"
                  className="inline-flex items-center gap-2 rounded-xl border border-ink-7 bg-white px-5 py-3 text-sm font-bold text-ink hover:border-primary-300"
                >
                  All categories <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-ink-7 bg-white">
              {category.image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={category.image_url}
                  alt={`${category.name} cab in ${cityName}`}
                  className="h-56 w-full object-cover"
                />
              ) : (
                <div className="flex h-56 items-center justify-center bg-ink-9 text-sm text-ink-4">
                  {category.name}
                </div>
              )}
              <div className="p-5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-ink-4">
                  Cars in this category
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {category.cars.length > 0 ? (
                    category.cars.map((c) => (
                      <Link
                        key={c.model.id}
                        href={`/cabs/cars/${c.model.slug}`}
                        className="rounded-full border border-ink-7 px-3 py-1.5 text-xs font-semibold text-ink-2 hover:border-primary-300 hover:text-primary-700"
                      >
                        {c.model.name}
                      </Link>
                    ))
                  ) : (
                    <span className="text-xs text-ink-4">
                      No car split out yet — the class fare is bookable.
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* ── Fares for the category ─────────────────────────────────── */}
          <div className="mt-10">
            <h2 className="text-xl font-extrabold text-ink">
              {category.name} fares in {cityName}
            </h2>
            <p className="mt-1 text-xs text-ink-4">
              {cardPriced
                ? `Every package on the card for this category. Included hours and kilometres are printed per row; prices are ${tax.gstEnabled ? "pre-tax" : "final"}.`
                : `Base fare plus a per-kilometre rate, with the minimum billed distance. The sample total is for the distance shown; prices are ${tax.gstEnabled ? "pre-tax" : "final"}.`}
            </p>
            {cardPriced ? (
              <div className="mt-4 space-y-6">
                {["LOCAL", "OUTSTATION", "DAILY"].map((rentalType) => {
                  const has = categoryClasses.some((cls) =>
                    cls.packages.some((p) => p.rental_type === rentalType),
                  );
                  if (!has) return null;
                  return (
                    <div key={rentalType}>
                      <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-ink-3">
                        {rentalType === "LOCAL"
                          ? "Local (hourly / full-day)"
                          : rentalType === "OUTSTATION"
                            ? "Outstation (one-way)"
                            : "Cab rent (per day)"}
                      </h3>
                      <CabRateTable
                        classes={categoryClasses}
                        rentalType={rentalType}
                        cityName={cityName}
                        tripType={rentalType}
                        bookHref={() =>
                          `/cabs/results?city_id=${data.cityId}&category_id=${category.id}&trip_type=${rentalType}&pickup=${encodeURIComponent(cityName)}`
                        }
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-2xl border border-ink-7 bg-white shadow-wt-sm">
                <table className="w-full min-w-[620px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-ink-7 bg-ink-9/60 text-[11px] uppercase tracking-[0.1em] text-ink-4">
                      <th className="px-4 py-3 font-extrabold">Trip</th>
                      <th className="px-4 py-3 font-extrabold">Base fare</th>
                      <th className="px-4 py-3 font-extrabold">Per km</th>
                      <th className="px-4 py-3 font-extrabold">Minimum</th>
                      <th className="px-4 py-3 font-extrabold">Sample</th>
                      <th className="px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {perKm.map((row) => (
                      <tr
                        key={`${row.vehicle_category_id}-${row.trip_type}`}
                        className="border-b border-ink-8 last:border-0"
                      >
                        <td className="px-4 py-3 text-sm font-bold text-ink">
                          {TRIP_LABEL[row.trip_type] ?? row.trip_type}
                        </td>
                        <td className="px-4 py-3 text-sm text-ink-2">
                          {inr(row.base_fare)}
                        </td>
                        <td className="px-4 py-3 text-sm text-ink-2">
                          {inr(row.per_km_rate)}/km
                        </td>
                        <td className="px-4 py-3 text-sm text-ink-2">
                          {row.minimum_km > 0 ? `${row.minimum_km} km` : "—"}
                        </td>
                        <td className="px-4 py-3 text-sm text-ink-3">
                          {Math.round(Number(row.sample_distance_km))} km ≈{" "}
                          <span className="font-extrabold text-ink">
                            {inr(row.estimated_total)}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            href={`/cabs/results?city_id=${data.cityId}&category_id=${category.id}&trip_type=${row.trip_type}&pickup=${encodeURIComponent(cityName)}`}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-ink px-3 py-2 text-[11px] font-bold text-white transition-colors hover:bg-ink-2"
                          >
                            Book <ArrowRight className="h-3 w-3" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* ── Cars in the category ───────────────────────────────────── */}
          {category.cars.length > 0 && (
            <div className="mt-10">
              <h2 className="text-xl font-extrabold text-ink">
                Choose your {category.name} car
              </h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {category.cars.map(({ model, from }) => (
                  <Link
                    key={model.id}
                    href={`/cabs/cars/${model.slug}`}
                    className="group overflow-hidden rounded-2xl border border-ink-7 bg-white transition-colors hover:border-primary-300"
                  >
                    <div className="h-36 bg-ink-9">
                      {model.image_url ?? category.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={(model.image_url ?? category.image_url) as string}
                          alt={`${model.name} ${category.name.toLowerCase()} cab`}
                          className="h-36 w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-36 items-center justify-center text-xs text-ink-4">
                          {category.name}
                        </div>
                      )}
                    </div>
                    <div className="p-4">
                      <p className="text-sm font-bold text-ink group-hover:text-primary-700">
                        {model.name}
                      </p>
                      <p className="mt-0.5 text-xs text-ink-4">
                        {model.seating_capacity ?? seats ?? "—"} seats
                        {from != null ? ` · from ${inr(from)}` : ""}
                        {model.luggage_capacity != null
                          ? ` · ${model.luggage_capacity} bags`
                          : ""}
                      </p>
                      <span className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-primary-700">
                        View fares{" "}
                        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* ── Other categories ──────────────────────────────────────── */}
          {fleet.length > 1 && (
            <div className="mt-10">
              <h2 className="text-xl font-extrabold text-ink">
                Other cab categories in {cityName}
              </h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {fleet
                  .filter((c) => c.slug !== category.slug)
                  .map((c) => (
                    <Link
                      key={c.id}
                      href={`/cabs/cars/category/${c.slug}`}
                      className="rounded-2xl border border-ink-7 bg-white p-4 transition-colors hover:border-primary-300"
                    >
                      <p className="text-sm font-bold text-ink">{c.name}</p>
                      <p className="mt-0.5 text-xs text-ink-4">
                        {c.seats ? `${c.seats} seats` : "Seats on request"}
                        {c.fare_from != null
                          ? ` · from ${inr(c.fare_from)}`
                          : ""}
                      </p>
                    </Link>
                  ))}
              </div>
            </div>
          )}

          {reviews && (
            <GuestReviews
              summary={reviews}
              subject={`a ${category.name} cab`}
            />
          )}

          <div className="mt-10 flex flex-wrap gap-2 text-xs">
            {[
              { href: "/cabs", label: "Book a cab" },
              { href: "/cabs/cars", label: "All cars & rates" },
              {
                href: `/cabs/prices/${citySlug(cityName)}`,
                label: `Cab price list · ${cityName}`,
              },
              { href: "/cabs/routes", label: "Outstation routes" },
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

      <PageFaq faqs={faqs} />
    </>
  );
}
