import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Fuel, Gauge, Settings2, Users } from "lucide-react";
import {
  fetchSelfDriveCar,
  fetchSelfDriveSettings,
} from "@/services/selfDriveService";
import SelfDriveBooking from "@/components/self-drive/SelfDriveBooking";
import JsonLd, {
  breadcrumbList,
  webPageSchema,
} from "@/components/sections/JsonLd";
import { absoluteImage, appUrl } from "@/services/seoService";

export const dynamicParams = true;
export const revalidate = 600;

function istDateInput(offsetDays: number) {
  const d = new Date(Date.now() + 19_800_000 + offsetDays * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(
    d.getUTCDate(),
  )}T09:00`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const car = await fetchSelfDriveCar(slug);
  // Titles here carry no brand suffix: the root layout's "%s | WayTero"
  // template adds exactly one, and a hardcoded copy doubled it.
  if (!car) return { title: "Self-drive car not found" };
  return {
    title: car.seo_title || `${car.name} Self-Drive Rental in Bhubaneswar`,
    description:
      car.seo_description ||
      `Rent a ${car.name} for self-drive in Bhubaneswar at ₹${car.per_day_price}/day. ${car.included_km_per_day} km/day included, ₹${car.extra_km_rate}/km extra, ₹${car.security_deposit} refundable deposit.`,
    keywords: car.seo_keywords?.split(",").map((k) => k.trim()),
    alternates: { canonical: `/self-drive/cars/${car.slug}` },
  };
}

export default async function SelfDriveCarPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ pickup?: string; return?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const [car, settings] = await Promise.all([
    fetchSelfDriveCar(slug),
    fetchSelfDriveSettings(),
  ]);
  if (!car) notFound();

  const pickup = query.pickup || istDateInput(1);
  const drop = query.return || istDateInput(2);

  // One car, one bookable offer. Price and allowance come from the same
  // record the booking widget quotes, so the markup cannot advertise a rate
  // checkout will not honour. Image falls back to the site-wide card.
  const path = `/self-drive/cars/${car.slug}`;
  const url = `${appUrl()}${path}`;
  const pageDescription =
    car.seo_description?.trim() ||
    car.description?.slice(0, 320) ||
    `Rent a ${car.name} for self-drive in ${car.city_name ?? "Bhubaneswar"} at ₹${car.per_day_price}/day, ${car.included_km_per_day} km/day included.`;
  const carJsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${url}#product`,
    name: car.name,
    description: pageDescription,
    url,
    image: [absoluteImage(car.image_url)],
    category: "Self-drive car rental",
    brand: car.brand
      ? { "@type": "Brand", name: car.brand }
      : { "@id": `${appUrl()}/#organization` },
    offers: {
      "@type": "Offer",
      priceCurrency: "INR",
      price: car.per_day_price,
      url,
      availability:
        car.vehicle_count > 0
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
      seller: { "@id": `${appUrl()}/#organization` },
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        price: car.per_day_price,
        priceCurrency: "INR",
        unitCode: "DAY",
      },
    },
    ...(car.seating_capacity
      ? {
          additionalProperty: {
            "@type": "PropertyValue",
            name: "Seating capacity",
            value: car.seating_capacity,
          },
        }
      : {}),
  };

  return (
    <div className="bg-slate-50 pb-16 pt-24 sm:pt-28">
      <JsonLd
        data={webPageSchema({
          name: car.seo_title || `${car.name} Self-Drive Rental`,
          description: pageDescription,
          path,
          image: car.image_url,
        })}
      />
      <JsonLd data={carJsonLd} />
      <JsonLd
        data={breadcrumbList([
          { name: "Home", path: "/" },
          { name: "Self-drive", path: "/self-drive" },
          { name: car.name, path },
        ])}
      />
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <Link
          href="/self-drive"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" /> All self-drive cars
        </Link>

        <div className="mt-5 grid gap-8 lg:grid-cols-[1.55fr_1fr]">
          <div>
            <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
              <div className="relative aspect-[16/9] bg-slate-100">
                {car.image_url ? (
                  <Image
                    src={car.image_url}
                    alt={car.name}
                    fill
                    priority
                    sizes="(max-width: 1024px) 100vw, 60vw"
                    className="object-cover"
                  />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-400">
                    <span className="text-6xl">🚗</span>
                    <span className="text-xs font-semibold uppercase tracking-wider">
                      Photos being added
                    </span>
                  </div>
                )}
              </div>
              <div className="p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h1 className="text-3xl font-black tracking-tight text-slate-900">
                      {car.name}
                    </h1>
                    <p className="mt-1 text-sm text-slate-500">
                      Self-drive · {car.city_name ?? "Bhubaneswar"}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-primary-50 px-4 py-2 text-right">
                    <div className="text-2xl font-black text-primary-700">
                      ₹{car.per_day_price.toLocaleString("en-IN")}
                    </div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-primary-700">
                      per day
                    </div>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    {
                      icon: Users,
                      label: "Seats",
                      value: car.seating_capacity
                        ? `${car.seating_capacity}`
                        : "—",
                    },
                    {
                      icon: Settings2,
                      label: "Gearbox",
                      value:
                        car.transmission === "AUTOMATIC" ? "Automatic" : "Manual",
                    },
                    {
                      icon: Fuel,
                      label: "Fuel",
                      value: car.fuel_type ?? "—",
                    },
                    {
                      icon: Gauge,
                      label: "Km included",
                      value: `${car.included_km_per_day} km/day`,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-2xl border border-slate-200 bg-slate-50 p-3"
                    >
                      <item.icon className="h-4 w-4 text-primary-600" />
                      <div className="mt-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        {item.label}
                      </div>
                      <div className="text-sm font-bold capitalize text-slate-900">
                        {item.value.toLowerCase()}
                      </div>
                    </div>
                  ))}
                </div>

                {car.description ? (
                  <p className="mt-5 text-sm leading-relaxed text-slate-600">
                    {car.description}
                  </p>
                ) : null}

                {car.features.length ? (
                  <div className="mt-5">
                    <h2 className="text-sm font-bold text-slate-900">
                      In this car
                    </h2>
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {car.features.map((feature) => (
                        <li
                          key={feature}
                          className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700"
                        >
                          {feature}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="mt-6 rounded-3xl border border-slate-200 bg-white p-6">
              <h2 className="text-lg font-extrabold text-slate-900">
                What the day rate covers
              </h2>
              <div className="mt-3 grid gap-3 text-sm text-slate-600 sm:grid-cols-2">
                <p>✅ {car.included_km_per_day} km included per rental day</p>
                <p>✅ 24-hour rental day from hand-over</p>
                <p>
                  📏 Extra km billed at ₹{car.extra_km_rate}/km, extra hours at ₹
                  {car.extra_hour_rate}/hour
                </p>
                <p>✅ Comprehensive insurance</p>
                <p>✅ Roadside assistance</p>
                <p>⛽ Fuel: same-to-same</p>
                <p>🧾 Tolls, parking and challans extra</p>
              </div>
              <p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                A refundable ₹{car.security_deposit.toLocaleString("en-IN")}{" "}
                deposit is collected at hand-over and returned after the car is
                inspected. Damage beyond insurance, fuel shortfall, challans and
                late return are deducted from it.
              </p>
            </div>

            {settings?.terms ? (
              <div className="mt-6 rounded-3xl border border-slate-200 bg-white p-6">
                <h2 className="text-lg font-extrabold text-slate-900">
                  Rental terms
                </h2>
                <pre className="mt-3 whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-600">
                  {settings.terms}
                </pre>
              </div>
            ) : null}
          </div>

          <div className="lg:sticky lg:top-24 lg:self-start">
            <SelfDriveBooking
              car={car}
              initialPickup={pickup}
              initialReturn={drop}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
