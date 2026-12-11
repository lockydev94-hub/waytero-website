import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Car,
  Check,
  Clock,
  Compass,
  Fuel,
  MapPin,
  Route as RouteIcon,
  ShieldCheck,
  Users,
} from "lucide-react";

import { Container, Section, Breadcrumb } from "@/components/ui";
import JsonLd, {
  breadcrumbList,
  faqPageSchema,
  ratingNode,
  reviewNodes,
  webPageSchema,
} from "@/components/sections/JsonLd";
import CabRateTable from "@/components/sections/CabRateTable";
import GuestReviews from "@/components/sections/GuestReviews";
import PageFaq, { type FaqItem } from "@/components/sections/PageFaq";
import { fetchCabCities, pickCabCity } from "@/lib/cabCity";
import {
  categoryLabel,
  categorySlug,
  fetchCabModelDetail,
  fetchCabReviews,
  fetchFleetRoutes,
  fetchFleetTours,
  fromLabel,
  minPackagePrice,
  type CabModelDetail,
} from "@/lib/cabFleet";
import { fetchTaxConfig } from "@/lib/taxConfig.server";
import {
  fetchCabPriceList,
  inr,
  type CabPriceClass,
} from "@/lib/cabPrices";
import { citySlug } from "@/lib/citySlug";
import { absoluteImage, appUrl, toMetadata } from "@/services/seoService";
import { getAvailability, serviceVisible } from "@/lib/availability";
import { BRAND } from "@/lib/brand";

// ============================================================
// /cabs/cars/{slug} — one car's landing page.
//
// The motor master names the car; the rate class that car is attached to
// prices it. Everything on the page (fares, "from" price, the results link)
// resolves through the same published card checkout charges from, so a car
// page cannot advertise a figure the booking flow will not honour.
//
// SEO is per car: the title carries the live starting fare, the Service offer
// is priced from the card, and the FAQ answers are built from the same values.
// ============================================================

export const dynamicParams = true;
export const revalidate = 900;

const TRIP_BY_RENTAL: Record<string, string> = {
  LOCAL: "LOCAL",
  OUTSTATION: "OUTSTATION",
  DAILY: "DAILY",
};

const RENTAL_LABEL: Record<string, string> = {
  LOCAL: "Local (hourly / full-day)",
  OUTSTATION: "Outstation (one-way)",
  DAILY: "Cab rent (per day)",
};

async function loadDetail(slug: string): Promise<CabModelDetail | null> {
  const cities = await fetchCabCities();
  const city = pickCabCity(cities);
  if (!city) return null;
  return fetchCabModelDetail(slug, city.id);
}

export async function generateStaticParams() {
  // Built from the same price list the car page reads, so every prerendered
  // slug has a published quote behind it.
  const cities = await fetchCabCities();
  const city = pickCabCity(cities);
  if (!city) return [];
  const list = await fetchCabPriceList(city.id);
  if (!list) return [];
  return list.classes.flatMap((cls) =>
    (cls.models ?? []).map((m) => ({ slug: m.slug })),
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const detail = await loadDetail(slug);
  if (!detail) return {};
  const { model, city_name } = detail;
  const price = fromLabel(detail);
  const noun = /bus/i.test(detail.category_name) ? "Bus" : "Cab";
  // The admin's own title wins, but the live fare is appended when it is not
  // already there — a price in the SERP is the strongest hook this page has.
  const base =
    model.seo_title?.trim() || `${model.name} ${noun} in ${city_name}`;
  const title =
    price && !base.includes("₹") ? `${base} from ${price}` : base;
  const seats = model.seating_capacity;
  const adminDescription = model.seo_description?.trim();
  const description =
    adminDescription && price && !adminDescription.includes("₹")
      ? `${adminDescription} From ${price}.`
      : adminDescription ||
        `Book a ${model.name} with driver in ${city_name}${
          price ? ` from ${price}` : ""
        }. ${seats ? `${seats}-seater, ` : ""}published local, outstation and daily packages, verified drivers and an upfront fare.`;
  return toMetadata(
    {
      title,
      description,
      image: model.image_url ?? detail.category_image_url ?? undefined,
      keywords: [
        ...(model.seo_keywords ?? "")
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean),
        `${model.name} cab ${city_name}`,
        `${model.name} taxi ${city_name}`,
        `${model.name} cab price`,
        `${model.name} car rental ${city_name}`,
      ],
    },
    `/cabs/cars/${model.slug}`,
  );
}

export default async function CabModelPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const detail = await loadDetail(slug);
  if (!detail) notFound();

  const av = await getAvailability();
  if (!serviceVisible(av, "CAB")) notFound();

  // Approved feedback on bookings whose assigned vehicle was this exact car.
  // Exact-model reviews are rare (they need a vehicle assignment), so the
  // class aggregate stands in when the car itself has none — it is real
  // feedback on the same Sedan/SUV product, disclosed as the class rating in
  // the block below rather than passed off as this car's own.
  const modelReviews = await fetchCabReviews({
    cityId: detail.city_id,
    modelId: detail.model.id,
  });
  const [routes, tours, classReviews, tax] = await Promise.all([
    fetchFleetRoutes(detail.city_name),
    fetchFleetTours(detail.city_id),
    modelReviews
      ? Promise.resolve(null)
      : fetchCabReviews({
          cityId: detail.city_id,
          categoryId: detail.category_id,
        }),
    fetchTaxConfig(),
  ]);
  const reviews = modelReviews ?? classReviews;

  const { model, city_name, category_name } = detail;
  const categoryLabelName = categoryLabel(category_name);
  const noun = /bus/i.test(categoryLabelName) ? "Bus" : "Cab";
  const seats = model.seating_capacity;
  const price = fromLabel(detail);
  const fromNumber = Number(detail.fare_from);
  const categoryHref = `/cabs/cars/category/${categorySlug(category_name)}`;
  const path = `/cabs/cars/${model.slug}`;
  const singleClass: CabPriceClass = {
    vehicle_class: detail.vehicle_class,
    vehicle_label: model.name,
    vehicle_models: null,
    seating_capacity: seats,
    vehicle_category_id: detail.category_id,
    category_name,
    image_url: model.image_url ?? detail.category_image_url,
    icon_url: model.icon_url ?? detail.category_icon_url,
    rate_source: detail.rate_source,
    models: [],
    packages: detail.packages,
  };

  // The deep link carries the car itself, so the results page opens on this
  // cab rather than the whole fleet.
  const bookHref = (rentalType: string) => {
    const trip = TRIP_BY_RENTAL[rentalType] ?? "LOCAL";
    return `/cabs/results?city_id=${detail.city_id}&category_id=${detail.category_id}&model_id=${model.id}&trip_type=${trip}&pickup=${encodeURIComponent(city_name)}`;
  };

  const byType = new Map<string, number>();
  for (const p of detail.packages) {
    const n = Number(p.price);
    if (!Number.isFinite(n)) continue;
    const prev = byType.get(p.rental_type);
    if (prev == null || n < prev) byType.set(p.rental_type, n);
  }
  const faqs: FaqItem[] = [];
  if (price) {
    const parts = Array.from(byType.entries()).map(
      ([type, value]) => `${RENTAL_LABEL[type] ?? type} from ${inr(value)}`,
    );
    faqs.push({
      question: `How much does a ${model.name} cost in ${city_name}?`,
      answer: `The published rate card prices the ${model.name} at ${parts.join(", ") || `from ${price}`}. Each package includes a set number of hours and kilometres; extra hours and kilometres are billed at the rates printed in the fare table. Checkout charges from the same card.`,
    });
  }
  faqs.push({
    question: `Does the ${model.name} come with a driver?`,
    answer: `Yes. Every WayTero ${noun.toLowerCase()} booking in ${city_name} includes a verified driver, fuel for the included kilometres and the driver allowance stated on the package. You are quoting the car, not renting it out yourself.${detail.self_drive ? ` If you would rather drive, the same car is also listed for self-drive at ${inr(detail.self_drive.per_day_price)} per day.` : ""}`,
  });
  const siblingFrom = minPackagePrice(detail.packages);
  if (seats) {
    faqs.push({
      question: `How many passengers can the ${model.name} carry?`,
      answer: `The ${model.name} is a ${seats}-seater${model.luggage_capacity ? ` with room for about ${model.luggage_capacity} bags` : ""}. It is booked as the ${detail.vehicle_label} class, so the fare you see is the class fare the operator is paid for this car.`,
    });
  }
  faqs.push({
    question: `Can I book the ${model.name} for an outstation trip from ${city_name}?`,
    answer: `Yes. Outstation packages are quoted per trip with included kilometres and a driver allowance, and longer itineraries can be booked on the daily (Cab Rent) product. The fare table above shows every option for this car, and the booking flow re-quotes the same card for your exact route.`,
  });

  // A cab with a driver is a hire Service, not a retail Product. Marking it
  // Product made Search Console chase shipping / return-policy / review fields
  // that a ride genuinely does not have, so the entity is modelled as Service
  // with the same card price and seat facts the page shows.
  const serviceSchema = {
    "@context": "https://schema.org",
    "@type": "Service",
    "@id": `${appUrl()}${path}#service`,
    name: `${model.name} ${noun} with driver in ${city_name}`,
    // `||`, not `??`: an admin-saved empty string is just as empty as null and
    // used to ship a Service with no description at all.
    description:
      model.description ||
      `${model.name} ${noun.toLowerCase()} hire in ${city_name} with a verified driver.`,
    category: `${categoryLabelName} ${noun.toLowerCase()}`,
    serviceType: `${noun} hire with driver`,
    url: `${appUrl()}${path}`,
    ...(model.image_url || detail.category_image_url
      ? { image: absoluteImage(model.image_url ?? detail.category_image_url) }
      : {}),
    provider: { "@id": `${appUrl()}/#organization` },
    areaServed: { "@type": "City", name: city_name },
    ...(reviews
      ? {
          aggregateRating: ratingNode(
            reviews.average_rating,
            reviews.total_reviews,
          ),
          review: reviewNodes(reviews.items),
        }
      : {}),
    ...(Number.isFinite(fromNumber)
      ? {
          offers: {
            "@type": "Offer",
            priceCurrency: "INR",
            price: fromNumber,
            url: `${appUrl()}${path}`,
            ...(model.available_vehicles > 0
              ? { availability: "https://schema.org/InStock" }
              : {}),
            seller: { "@id": `${appUrl()}/#organization` },
          },
        }
      : {}),
    ...(seats
      ? {
          additionalProperty: [
            {
              "@type": "PropertyValue",
              name: "Seating capacity",
              value: seats,
            },
            ...(model.luggage_capacity
              ? [
                  {
                    "@type": "PropertyValue",
                    name: "Luggage capacity",
                    value: model.luggage_capacity,
                  },
                ]
              : []),
          ],
        }
      : {}),
  };

  const image = model.image_url ?? detail.category_image_url;
  const icon = model.icon_url ?? detail.category_icon_url;

  return (
    <>
      <JsonLd
        data={breadcrumbList([
          { name: "Home", path: "/" },
          { name: "Cabs", path: "/cabs" },
          { name: "Cars", path: "/cabs/cars" },
          { name: categoryLabelName, path: categoryHref },
          { name: model.name, path },
        ])}
      />
      <JsonLd data={serviceSchema} />
      <JsonLd data={faqPageSchema(faqs)} />
      <JsonLd
        data={webPageSchema({
          name: `${model.name} ${noun} in ${city_name}`,
          description:
            model.description ??
            `Published ${model.name} fares in ${city_name}, with local, outstation and daily packages.`,
          path,
        })}
      />

      <Section className="pt-6">
        <Container>
          <Breadcrumb
            items={[
              { label: "Home", href: "/" },
              { label: "Cabs", href: "/cabs" },
              { label: "Cars", href: "/cabs/cars" },
              { label: categoryLabelName, href: categoryHref },
              { label: model.name },
            ]}
          />

          <div className="mt-5 grid items-start gap-6 lg:grid-cols-[1.05fr_0.95fr]">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={categoryHref}
                  className="rounded-full bg-primary-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-primary-700 hover:bg-primary-100"
                >
                  {categoryLabelName}
                </Link>
                {model.is_featured && (
                  <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700">
                    Popular
                  </span>
                )}
                <span className="inline-flex items-center gap-1 rounded-full bg-ink-9 px-2.5 py-1 text-[11px] font-semibold text-ink-3">
                  <ShieldCheck className="h-3 w-3 text-success-600" /> Driver
                  included
                </span>
              </div>

              <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
                {model.name} {noun} in {city_name}
                {price ? (
                  <span className="mt-2 block text-xl font-bold text-primary-700 sm:text-2xl">
                    from {price}
                  </span>
                ) : null}
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-3">
                {model.description ??
                  `The ${model.name} is booked with a verified driver at the published ${detail.vehicle_label} rate. Every local, outstation and daily package below comes from the same rate card checkout charges from — no call-for-price.`}
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-ink-3">
                {seats != null && (
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="h-4 w-4 text-ink-4" /> {seats} seats
                  </span>
                )}
                {model.luggage_capacity != null && (
                  <span className="inline-flex items-center gap-1.5">
                    <Briefcase className="h-4 w-4 text-ink-4" />{" "}
                    {model.luggage_capacity} bags
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Car className="h-4 w-4 text-ink-4" /> {detail.vehicle_label}
                </span>
                {model.available_vehicles > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-success-700">
                    <Check className="h-4 w-4" /> {model.available_vehicles} in
                    this city&apos;s fleet
                  </span>
                )}
              </div>

              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href={bookHref("LOCAL")}
                  className="inline-flex items-center gap-2 rounded-xl bg-ink px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-ink-2"
                >
                  Book this {noun.toLowerCase()} <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href={categoryHref}
                  className="inline-flex items-center gap-2 rounded-xl border border-ink-7 bg-white px-5 py-3 text-sm font-bold text-ink hover:border-primary-300"
                >
                  Compare {categoryLabelName}{" "}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>

              {model.features.length > 0 && (
                <div className="mt-6 flex flex-wrap gap-2">
                  {model.features.map((feature) => (
                    <span
                      key={feature}
                      className="inline-flex items-center gap-1.5 rounded-full border border-ink-7 bg-white px-3 py-1.5 text-xs font-medium text-ink-2"
                    >
                      <Check className="h-3.5 w-3.5 text-success-600" />
                      {feature}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-2xl border border-ink-7 bg-white shadow-wt-sm">
              <div className="relative">
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={image}
                    alt={`${model.name} ${noun.toLowerCase()} in ${city_name}`}
                    className="h-64 w-full object-cover sm:h-72"
                  />
                ) : (
                  <div className="flex h-64 items-center justify-center bg-ink-9 text-sm text-ink-4">
                    Photo coming soon
                  </div>
                )}
                {price && (
                  <span className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-full bg-white/95 px-3 py-1.5 text-xs font-extrabold text-ink shadow">
                    {icon ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={icon}
                        alt=""
                        className="h-4 w-4 object-contain"
                      />
                    ) : (
                      <Clock className="h-3.5 w-3.5 text-primary-600" />
                    )}
                    From {price}
                  </span>
                )}
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-5 text-sm">
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wide text-ink-4">
                    Vehicle class
                  </dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {detail.vehicle_label}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wide text-ink-4">
                    Category
                  </dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {categoryLabelName}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wide text-ink-4">
                    Seats
                  </dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {seats ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wide text-ink-4">
                    Price source
                  </dt>
                  <dd className="mt-0.5 font-semibold text-ink">
                    {detail.rate_source === "CITY"
                      ? `${city_name} rate card`
                      : "Platform rate card"}
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          {/* ── Fare table ─────────────────────────────────────────────── */}
          <div className="mt-10">
            <h2 className="text-xl font-extrabold text-ink">
              {model.name} fares in {city_name}
            </h2>
            <p className="mt-1 text-xs text-ink-4">
              <Clock className="mr-1 inline h-3.5 w-3.5" />
              Prices are {tax.gstEnabled ? "pre-tax" : "final"}. Included hours
              and kilometres are shown for every package; extra use is billed
              at the rates beside each row.
            </p>
            <div className="mt-4 space-y-6">
              {["LOCAL", "OUTSTATION", "DAILY"].map((rentalType) => {
                const has = detail.packages.some(
                  (p) => p.rental_type === rentalType,
                );
                if (!has) return null;
                return (
                  <div key={rentalType}>
                    <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-ink-3">
                      {RENTAL_LABEL[rentalType]}
                    </h3>
                    <CabRateTable
                      classes={[singleClass]}
                      rentalType={rentalType}
                      cityName={city_name}
                      tripType={rentalType}
                      bookHref={() => bookHref(rentalType)}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* ── What a booking includes ────────────────────────────────── */}
          <div className="mt-10 grid gap-3 sm:grid-cols-3">
            {[
              {
                Icon: BadgeCheck,
                title: "Verified driver",
                body: `A background-checked driver is part of every ${noun.toLowerCase()} booking — you are never handed the keys unless you book self-drive.`,
              },
              {
                Icon: ReceiptIcon,
                title: "The card fare, not a quote",
                body: `The figures above come from the same rate card the ${city_name} checkout charges from, so the price you see is the price the booking is created at.`,
              },
              {
                Icon: ShieldCheck,
                title: "Extras shown, not hidden",
                body: "Extra hours, extra kilometres, night charge and driver allowance are printed with each package instead of appearing at the payment step.",
              },
            ].map(({ Icon, title, body }) => (
              <div
                key={title}
                className="rounded-2xl border border-ink-7 bg-white p-5"
              >
                <Icon className="h-5 w-5 text-primary-600" />
                <h3 className="mt-2 text-sm font-extrabold text-ink">{title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-ink-3">{body}</p>
              </div>
            ))}
          </div>

          {/* ── Self-drive twin ───────────────────────────────────────── */}
          {detail.self_drive && (
            <div className="mt-10 overflow-hidden rounded-2xl border border-primary-200 bg-primary-50">
              <div className="grid gap-5 p-5 sm:grid-cols-[1fr_auto] sm:items-center">
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-primary-700">
                    Prefer to drive yourself?
                  </p>
                  <h2 className="mt-1 text-lg font-extrabold text-ink">
                    {detail.self_drive.name} self-drive from{" "}
                    {inr(detail.self_drive.per_day_price)}/day
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-ink-3">
                    The same car without a driver — daily km allowance included,
                    refundable security deposit of{" "}
                    {inr(detail.self_drive.security_deposit)}, and a
                    {detail.self_drive.transmission === "AUTOMATIC"
                      ? " automatic"
                      : " manual"}{" "}
                    transmission.
                    {detail.self_drive.vehicle_count > 0
                      ? ` ${detail.self_drive.vehicle_count} available for self-drive.`
                      : ""}
                  </p>
                </div>
                <Link
                  href={`/self-drive/cars/${detail.self_drive.slug}`}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary-600 px-5 py-3 text-sm font-bold text-white hover:bg-primary-700"
                >
                  View self-drive rates <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          )}

          {/* ── Related routes ───────────────────────────────────────── */}
          {routes.length > 0 && (
            <div className="mt-10">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <h2 className="text-xl font-extrabold text-ink">
                    Outstation routes from {city_name}
                  </h2>
                  <p className="mt-1 text-xs text-ink-4">
                    Starting fares on the published card. Open a route to see
                    the {model.name}&apos;s own fare for it.
                  </p>
                </div>
                <Link
                  href="/cabs/routes"
                  className="shrink-0 text-xs font-bold text-primary-700 hover:text-primary-800"
                >
                  All routes →
                </Link>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {routes.map((route) => (
                  <Link
                    key={route.slug}
                    href={`/cabs/routes/${route.slug}`}
                    className="group rounded-2xl border border-ink-7 bg-white p-4 transition-colors hover:border-primary-300"
                  >
                    <p className="flex items-center gap-1.5 text-sm font-bold text-ink">
                      <MapPin className="h-4 w-4 text-primary-600" />
                      {route.origin_label} → {route.destination_label}
                    </p>
                    <p className="mt-1 text-xs text-ink-4">
                      {Math.round(Number(route.distance_km))} km · from{" "}
                      {route.starting_fare != null
                        ? inr(route.starting_fare)
                        : "card"}
                    </p>
                    <span className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-primary-700">
                      See fares{" "}
                      <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* ── Related tour packages ────────────────────────────────── */}
          {tours.length > 0 && (
            <div className="mt-10">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <h2 className="text-xl font-extrabold text-ink">
                    Tour packages from {city_name}
                  </h2>
                  <p className="mt-1 text-xs text-ink-4">
                    Add a car and driver to a planned itinerary — every package
                    is priced by the partner who runs it.
                  </p>
                </div>
                <Link
                  href={`/tours/in/${citySlug(city_name)}`}
                  className="shrink-0 text-xs font-bold text-primary-700 hover:text-primary-800"
                >
                  All tours →
                </Link>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {tours.map((tour) => (
                  <Link
                    key={tour.id}
                    href={`/tours/${tour.slug}`}
                    className="group rounded-2xl border border-ink-7 bg-white p-4 transition-colors hover:border-primary-300"
                  >
                    <p className="flex items-center gap-1.5 text-sm font-bold text-ink">
                      <Compass className="h-4 w-4 text-primary-600" />
                      {tour.package_name}
                    </p>
                    <p className="mt-1 text-xs text-ink-4">
                      {tour.duration_days}D/{tour.duration_nights}N
                      {tour.starting_price != null
                        ? ` · from ${inr(tour.starting_price)}`
                        : ""}
                    </p>
                    <span className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-primary-700">
                      View package{" "}
                      <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* ── Same class ───────────────────────────────────────────── */}
          {detail.siblings.length > 0 && (
            <div className="mt-10">
              <h2 className="text-xl font-extrabold text-ink">
                Other {detail.vehicle_label} cars in {city_name}
              </h2>
              <p className="mt-1 text-xs text-ink-4">
                Same rate class, same fares — pick the car you would rather
                travel in.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {detail.siblings.map((sibling) => {
                  const siblingImage =
                    sibling.image_url ?? detail.category_image_url;
                  return (
                    <Link
                      key={sibling.id}
                      href={`/cabs/cars/${sibling.slug}`}
                      className="group overflow-hidden rounded-2xl border border-ink-7 bg-white transition-colors hover:border-primary-300"
                    >
                      <div className="h-32 bg-ink-9">
                        {siblingImage ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={siblingImage}
                            alt={`${sibling.name} ${noun.toLowerCase()}`}
                            className="h-32 w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-32 items-center justify-center text-xs text-ink-4">
                            {detail.vehicle_label}
                          </div>
                        )}
                      </div>
                      <div className="p-4">
                        <p className="text-sm font-bold text-ink">
                          {sibling.name}
                        </p>
                        <p className="mt-0.5 text-xs text-ink-4">
                          {sibling.seating_capacity ?? seats ?? "—"} seats
                          {siblingFrom != null
                            ? ` · from ${inr(siblingFrom)}`
                            : ""}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}

          {reviews && (
            <GuestReviews
              summary={reviews}
              subject={
                modelReviews
                  ? `the ${model.name}`
                  : `the ${categoryLabelName} class`
              }
            />
          )}

          {/* ── Internal links ───────────────────────────────────────── */}
          <div className="mt-10 flex flex-wrap gap-2 text-xs">
            {[
              { href: "/cabs", label: "Book a cab" },
              { href: "/cabs/cars", label: "All cars & rates" },
              { href: categoryHref, label: `${categoryLabelName} cars` },
              {
                href: `/cabs/prices/${citySlug(city_name)}`,
                label: `Cab price list · ${city_name}`,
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

          <p className="mt-8 flex flex-wrap items-center gap-2 text-xs text-ink-4">
            <RouteIcon className="h-3.5 w-3.5" />
            Lowest listed package:{" "}
            <strong className="text-ink-2">{price ?? "—"}</strong> ·{" "}
            {BRAND.name} · {city_name}
            {detail.state_name ? `, ${detail.state_name}` : ""}
          </p>
        </Container>
      </Section>

      <PageFaq faqs={faqs} />
    </>
  );
}

// A receipt glyph for the "card fare" card; kept local so the icon import
// list above stays one name per concept.
function ReceiptIcon({ className }: { className?: string }) {
  return <Fuel className={className} />;
}
