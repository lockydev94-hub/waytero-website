import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound, permanentRedirect } from "next/navigation";
import {
  ArrowRight,
  Car,
  CheckCircle2,
  Clock3,
  KeyRound,
  MapPin,
  Sparkles,
  Sun,
  Compass,
  Route,
} from "lucide-react";
import {
  Breadcrumb,
  Carousel,
  Container,
  MotionStagger,
  MotionStaggerItem,
  Section,
} from "@/components/ui";
import JsonLd, { breadcrumbList, webPageSchema } from "@/components/sections/JsonLd";
import {
  driveTime,
  getDestination,
  getDestinations,
  kindLabel,
} from "@/services/destinationService";
import { absoluteImage, appUrl, toMetadata } from "@/services/seoService";
import { BRAND } from "@/lib/brand";
import { categorySlug } from "@/lib/cabFleet";
import { fetchCabCities } from "@/lib/cabCity";
import { citySlug } from "@/lib/citySlug";

// ============================================================
// /destinations/[slug] — one place, sold as a trip.
//
// Order is deliberate: the place first (what it is, how far, the best time),
// then the inventory that gets you there (cabs priced by the live engine,
// self-drive, tour packages), then nearby places. FAQ and JSON-LD are
// server-rendered so Google reads the same content a visitor does.
// ============================================================

export const revalidate = 300;

const INR = (value: number) =>
  `₹${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

type Props = { params: Promise<{ slug: string }> };

export async function generateStaticParams() {
  const destinations = await getDestinations();
  return destinations.map((d) => ({ slug: d.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const d = await getDestination(slug);
  if (!d) return { title: "Destination not found", robots: { index: false } };
  const city = d.distance.from_city;
  return toMetadata(
    {
      title: d.seo.title?.trim() || `${d.name} Cabs & Tours from ${city}`,
      description:
        d.seo.description?.trim() ||
        d.summary ||
        `Cab and tour packages to ${d.name} from ${city}.`,
      keywords: d.seo.keywords
        ? d.seo.keywords.split(",").map((k) => k.trim()).filter(Boolean)
        : [
            `cab to ${d.name}`,
            `${d.name} from Bhubaneswar`,
            `${d.name} tour package`,
          ],
      image: d.media.cover_image_url ?? undefined,
    },
    `/destinations/${slug}`,
  );
}

export default async function DestinationPage({ params }: Props) {
  const { slug } = await params;
  const d = await getDestination(slug);
  if (!d) {
    // Retired /destinations/{city} family: those URLs pointed at "places we
    // drive to from {city}", which is now /destinations. Rather than 404 a
    // URL Google still has indexed, send a city name to that city's published
    // rate card — the closest live page for the same intent. Unknown slugs
    // stay 404s so typos and broken inbound links don't quietly "succeed".
    const cities = await fetchCabCities();
    if (cities.some((c) => citySlug(c.name) === slug)) {
      permanentRedirect(`/cabs/prices/${slug}`);
    }
    notFound();
  }

  const city = d.distance.from_city;
  // Every cab CTA on this page deep-links into the live results page with the
  // trip already described: outstation, the pricing city, the place as the
  // drop and the distance the fares were quoted for. Same URL shape the route
  // pages use, so the number on this page is the number the results page shows.
  const cabParams = new URLSearchParams({
    trip_type: "OUTSTATION",
    pickup: city,
    drop: d.name,
  });
  if (d.cabs.pricing_city_id != null) {
    cabParams.set("city_id", String(d.cabs.pricing_city_id));
  }
  if (d.distance.km != null) {
    cabParams.set("distance_km", String(d.distance.km));
  }
  const cabHref = `/cabs/results?${cabParams.toString()}`;
  // A card books its own class: the results page opens filtered to it.
  const cabHrefFor = (categoryId: number) => {
    const p = new URLSearchParams(cabParams);
    p.set("category_id", String(categoryId));
    return `/cabs/results?${p.toString()}`;
  };
  // "Udayagiri–Ratnagiri–Lalitgiri" → "Udayagiri" for button labels.
  const shortName = d.name.split(/[–—-]/)[0].trim() || d.name;
  const ctaName = d.name.length > 24 ? shortName : d.name;
  const pageUrl = `${appUrl()}/destinations/${slug}`;
  const image = absoluteImage(d.media.cover_image_url);
  const description =
    d.summary || d.description?.slice(0, 300) || `${d.name} from ${city}.`;
  const facts = [
    { label: "Distance", value: d.distance.km != null ? `${d.distance.km} km from ${city}` : null },
    { label: "Drive time", value: driveTime(d.distance.drive_time_minutes) },
    { label: "District", value: d.geography.district },
    { label: "Best time", value: d.best_time },
    { label: "Ideal stay", value: d.ideal_duration },
    { label: "Place type", value: kindLabel(d.kind) },
  ].filter((f): f is { label: string; value: string } => Boolean(f.value));

  const attractionJsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "TouristAttraction",
    "@id": `${pageUrl}#attraction`,
    name: d.name,
    description,
    url: pageUrl,
    image: [image],
    touristType: "Leisure travellers, pilgrims and families",
    address: {
      "@type": "PostalAddress",
      ...(d.geography.local_area ? { streetAddress: d.geography.local_area } : {}),
      addressLocality: d.geography.district || d.geography.city_name,
      addressRegion: d.geography.state_name || "Odisha",
      addressCountry: "IN",
    },
    ...(d.geography.latitude != null && d.geography.longitude != null
      ? {
          geo: {
            "@type": "GeoCoordinates",
            latitude: d.geography.latitude,
            longitude: d.geography.longitude,
          },
        }
      : {}),
    ...(d.tours.length > 0
      ? {
          subjectOf: d.tours.slice(0, 5).map((t) => ({
            "@type": "TouristTrip",
            name: t.package_name,
            url: `${appUrl()}/tours/${t.slug}`,
            ...(t.short_description
              ? { description: t.short_description }
              : {}),
            provider: { "@id": `${appUrl()}/#organization` },
            ...(t.starting_price != null && t.starting_price > 0
              ? {
                  offers: {
                    "@type": "Offer",
                    priceCurrency: "INR",
                    price: t.starting_price,
                    url: `${appUrl()}/tours/${t.slug}`,
                  },
                }
              : {}),
          })),
        }
      : {}),
  };

  return (
    <>
      <JsonLd
        data={webPageSchema({
          name: d.seo.title?.trim() || `${d.name} from ${city}`,
          description,
          path: `/destinations/${slug}`,
          image,
        })}
      />
      <JsonLd data={attractionJsonLd} />
      <JsonLd
        data={breadcrumbList([
          { name: "Home", path: "/" },
          { name: "Destinations", path: "/destinations" },
          { name: d.name, path: `/destinations/${slug}` },
        ])}
      />
      {d.faqs.length > 0 && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: d.faqs.map((f) => ({
              "@type": "Question",
              name: f.question,
              acceptedAnswer: { "@type": "Answer", text: f.answer },
            })),
          }}
        />
      )}

      {/* ── Hero ─────────────────────────────────────────────────
          The cover image sits in its own framed panel beside the headline,
          never as a full-bleed background. Destination covers are often
          designed posters with type printed into them; under an H1 the text
          collides and the photo reads as a dark smear. Framed, it can only
          ever look like a photo — and the headline keeps full contrast on
          phones, where a background crop also ate the title. */}
      <section className="relative isolate overflow-hidden bg-ink-900 text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(120%_120%_at_12%_-10%,rgba(37,99,235,0.40),transparent_58%),radial-gradient(90%_90%_at_100%_110%,rgba(240,90,34,0.24),transparent_55%)]"
        />
        <Container size="lg" className="relative py-8 sm:py-14 lg:py-16">
          <Breadcrumb
            className="mb-6 [&_a]:text-white/70 [&_a:hover]:text-white [&_span]:text-white"
            items={[{ label: "Destinations", href: "/destinations" }, { label: d.name }]}
          />
          <div className="grid gap-8 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-12">
            {/* min-w-0: a grid item's automatic minimum is its content width,
                so one long place-name would widen the whole page on a phone. */}
            <div className="min-w-0">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.14em] text-accent-200 backdrop-blur">
                <Compass className="h-3.5 w-3.5" /> {kindLabel(d.kind)}
                {d.geography.district ? ` · ${d.geography.district}` : ""}
              </span>
              {/* Names arrive with en dashes (Udayagiri–Ratnagiri–Lalitgiri),
                  which are not soft-wrap points: without `break-words` the
                  headline pushes the whole page wider than a phone viewport. */}
              <h1 className="mt-4 break-words text-[1.75rem] font-black leading-[1.1] tracking-tight sm:text-5xl sm:leading-[1.08] lg:text-[3.4rem]">
                {d.name}
              </h1>
              {d.tagline && (
                <p className="mt-3 max-w-2xl text-base font-medium leading-relaxed text-white/80 sm:text-lg">
                  {d.tagline}
                </p>
              )}
              <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold text-white/85">
                {d.distance.km != null && (
                  <span className="inline-flex items-center gap-2">
                    <Route className="h-4 w-4 text-accent-300" />
                    {d.distance.km} km from {city}
                  </span>
                )}
                {driveTime(d.distance.drive_time_minutes) && (
                  <span className="inline-flex items-center gap-2">
                    <Clock3 className="h-4 w-4 text-accent-300" />
                    {driveTime(d.distance.drive_time_minutes)} drive
                  </span>
                )}
                {d.best_time && (
                  <span className="inline-flex items-center gap-2">
                    <Sun className="h-4 w-4 text-accent-300" />
                    {d.best_time}
                  </span>
                )}
              </div>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  href={cabHref}
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3.5 text-sm font-extrabold text-primary-800 shadow-wt-lg transition-all hover:-translate-y-0.5"
                >
                  Book a cab to {ctaName} <ArrowRight className="h-4 w-4" />
                </Link>
                {d.tours.length > 0 && (
                  <Link
                    href="#tours"
                    className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-6 py-3.5 text-sm font-bold text-white backdrop-blur transition-all hover:bg-white/20"
                  >
                    {d.tours.length} tour package{d.tours.length === 1 ? "" : "s"}
                  </Link>
                )}
              </div>
            </div>

            {/* Media panel — video when the admin uploaded one, else the
                cover photo. `order-first` on phones puts the place on top
                without moving the H1 earlier in the DOM. */}
            <div className="relative order-first aspect-[16/10] overflow-hidden rounded-3xl bg-gradient-to-br from-primary-700 to-accent-700 ring-1 ring-white/15 shadow-2xl lg:order-last lg:aspect-[4/3]">
              {d.media.hero_video_url ? (
                <video
                  className="absolute inset-0 h-full w-full object-cover"
                  src={d.media.hero_video_url}
                  poster={d.media.cover_image_url ?? undefined}
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="metadata"
                />
              ) : d.media.cover_image_url ? (
                <Image
                  src={d.media.cover_image_url}
                  alt={d.media.cover_image_alt}
                  fill
                  priority
                  sizes="(max-width: 1024px) 100vw, 520px"
                  className="object-cover"
                />
              ) : (
                <div className="absolute inset-0 grid place-items-center text-white/60">
                  <Compass className="h-12 w-12" />
                </div>
              )}
              {d.distance.km != null && (
                <span className="absolute left-4 top-4 rounded-full bg-ink-900/60 px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wider text-white backdrop-blur">
                  {d.distance.km} km · {city}
                </span>
              )}
            </div>
          </div>
        </Container>
      </section>

      {/* ── Facts strip ──────────────────────────────────────── */}
      {facts.length > 0 && (
        <section className="border-b border-ink-7 bg-white">
          <Container size="wide" className="grid grid-cols-2 gap-4 py-6 sm:grid-cols-3 lg:grid-cols-6">
            {facts.map((f) => (
              <div key={f.label}>
                <div className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-ink-4">
                  {f.label}
                </div>
                <div className="mt-1 text-sm font-bold text-ink">{f.value}</div>
              </div>
            ))}
          </Container>
        </section>
      )}

      {/* ── Story + highlights ───────────────────────────────── */}
      <Section bg="white" pad="md">
        <Container size="lg">
          <div className="grid gap-10 lg:grid-cols-[1.6fr_1fr]">
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
                About {d.name}
              </h2>
              <div className="mt-4 space-y-4 text-[15px] leading-relaxed text-ink-3">
                {(d.description || d.summary || "")
                  .split(/\n{2,}/)
                  .filter(Boolean)
                  .map((para, i) => (
                    <p key={i}>{para}</p>
                  ))}
              </div>
            </div>
            {d.highlights.length > 0 && (
              <aside className="rounded-3xl border border-ink-7 bg-ink-9/60 p-5">
                <h2 className="text-sm font-extrabold uppercase tracking-[0.14em] text-ink-4">
                  Don't miss
                </h2>
                <ul className="mt-3 space-y-3">
                  {d.highlights.map((h) => (
                    <li key={h.title} className="flex gap-3">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary-600" />
                      <div>
                        <div className="text-sm font-bold text-ink">{h.title}</div>
                        {h.text && (
                          <p className="mt-0.5 text-xs leading-relaxed text-ink-3">{h.text}</p>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </aside>
            )}
          </div>
        </Container>
      </Section>

      {/* ── Gallery ──────────────────────────────────────────── */}
      {d.media.gallery.length > 0 && (
        <Section bg="muted" pad="sm">
          <Container size="wide">
            <h2 className="mb-4 text-xl font-extrabold tracking-tight text-ink">
              {d.name} in pictures
            </h2>
            <Carousel ariaLabel={`${d.name} photos`}>
              {d.media.gallery.slice(0, 8).map((g, i) => (
                <MotionStaggerItem
                  key={`${g.image_url}-${i}`}
                  className="h-full w-[78%] min-w-[240px] max-w-[420px] shrink-0 grow snap-start sm:w-[360px]"
                >
                  <figure className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-ink-7">
                    <Image
                      src={g.image_url}
                      alt={g.alt_text}
                      width={720}
                      height={540}
                      sizes="(max-width: 640px) 78vw, 360px"
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                    {g.caption && (
                      <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink-900/80 to-transparent p-3 text-xs font-semibold text-white">
                        {g.caption}
                      </figcaption>
                    )}
                  </figure>
                </MotionStaggerItem>
              ))}
            </Carousel>
          </Container>
        </Section>
      )}

      {/* ── Cabs (live fares) ────────────────────────────────── */}
      <Section bg="white" pad="md" id="cabs">
        <Container size="wide">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
                Cabs to {d.name} from {city}
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-3">
                Outstation package prices from the live {city} rate card — the same quote
                checkout charges. Included kilometres, extra-km rate and driver allowance are
                shown, so there is no meter surprise at the end of the drive.
              </p>
            </div>
            {d.cabs.route_slug && (
              <Link
                href={`/cabs/routes/${d.cabs.route_slug}`}
                className="inline-flex items-center gap-1.5 text-sm font-bold text-primary-700 hover:text-primary-800"
              >
                Full route page <ArrowRight className="h-4 w-4" />
              </Link>
            )}
          </div>

          {d.cabs.vehicles.length > 0 ? (
            <MotionStagger className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {d.cabs.vehicles.map((v) => (
                <MotionStaggerItem key={v.vehicle_category_id} className="h-full">
                  <div className="flex h-full flex-col rounded-2xl border border-ink-7 bg-white p-4 transition-all hover:border-primary-300 hover:shadow-wt-lg">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-600/10 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-primary-700">
                        <Car className="h-3 w-3" /> {v.vehicle_class}
                      </span>
                      {v.seating_capacity && (
                        <span className="text-[11px] font-semibold text-ink-4">
                          {v.seating_capacity} seats
                        </span>
                      )}
                    </div>
                    <h3 className="mt-3 text-base font-extrabold text-ink">
                      <Link
                        href={`/cabs/cars/category/${categorySlug(v.category_name)}`}
                        className="transition-colors hover:text-primary-600 hover:underline"
                      >
                        {v.category_name}
                      </Link>
                    </h3>
                    {v.vehicle_models && (
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-ink-4">{v.vehicle_models}</p>
                    )}
                    <div className="mt-3 text-2xl font-black text-ink">{INR(v.total)}</div>
                    <p className="text-[11px] font-semibold text-ink-4">
                      {v.included_km} km included · {INR(v.extra_km_rate)}/extra km
                    </p>
                    {v.driver_allowance > 0 && (
                      <p className="mt-1 text-[11px] text-ink-4">
                        Driver allowance {INR(v.driver_allowance)} included
                      </p>
                    )}
                    <Link
                      href={cabHrefFor(v.vehicle_category_id)}
                      className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary-600 px-4 py-2.5 text-xs font-extrabold text-white transition-colors hover:bg-primary-700"
                    >
                      Book this cab <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </MotionStaggerItem>
              ))}
            </MotionStagger>
          ) : (
            <div className="mt-6 rounded-2xl border border-dashed border-ink-7 bg-ink-9/50 p-5 text-sm text-ink-3">
              Live fares for this distance are being configured. You can still book a cab —
              the fare is quoted before you confirm.
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              href={cabHref}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-primary-500 via-primary-600 to-primary-800 px-5 py-3 text-sm font-bold text-white shadow-wt-primary transition-all hover:-translate-y-0.5"
            >
              Compare all cabs <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href={d.cabs.self_drive_href}
              className="inline-flex items-center gap-2 rounded-xl border border-ink-7 bg-white px-5 py-3 text-sm font-bold text-ink-2 transition-all hover:border-primary-300 hover:text-primary-700"
            >
              <KeyRound className="h-4 w-4" /> Self-drive from {city}
            </Link>
          </div>
        </Container>
      </Section>

      {/* ── Tours ────────────────────────────────────────────── */}
      {d.tours.length > 0 && (
        <Section bg="muted" pad="md" id="tours">
          <Container size="wide">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
                  Tour packages covering {d.name}
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-3">
                  Fixed departures and private trips with the sightseeing, stays and
                  transfers already planned.
                </p>
              </div>
              <Link
                href="/tours"
                className="inline-flex items-center gap-1.5 text-sm font-bold text-primary-700 hover:text-primary-800"
              >
                All tour packages <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {d.tours.map((t) => (
                <Link
                  key={t.id}
                  href={`/tours/${t.slug}`}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-ink-7 bg-white transition-all duration-500 hover:-translate-y-1 hover:border-primary-300 hover:shadow-wt-lg"
                >
                  <div className="relative aspect-[3/2] overflow-hidden bg-gradient-to-br from-primary-50 to-accent-50">
                    {t.primary_image_url ? (
                      <Image
                        src={t.primary_image_url}
                        alt={`${t.package_name} tour in ${d.name}`}
                        width={480}
                        height={320}
                        sizes="(max-width: 640px) 100vw, 33vw"
                        className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                      />
                    ) : (
                      <div className="absolute inset-0 grid place-items-center">
                        <Sparkles className="h-8 w-8 text-primary-300" />
                      </div>
                    )}
                    <span className="absolute right-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-ink backdrop-blur">
                      {t.duration_days}D / {t.duration_nights}N
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <h3 className="line-clamp-2 text-sm font-extrabold leading-snug text-ink group-hover:text-primary-700">
                      {t.package_name}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-3">
                      {t.short_description}
                    </p>
                    {t.starting_price != null && t.starting_price > 0 && (
                      <p className="mt-auto pt-3 text-xs font-semibold text-ink-4">
                        From{" "}
                        <span className="text-base font-black text-ink">
                          {INR(t.starting_price)}
                        </span>{" "}
                        per person
                      </p>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          </Container>
        </Section>
      )}

      {/* ── FAQ ──────────────────────────────────────────────── */}
      {d.faqs.length > 0 && (
        <Section bg="white" pad="md">
          <Container size="lg">
            <h2 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
              {d.name} travel questions
            </h2>
            <div className="mt-5 divide-y divide-ink-7 overflow-hidden rounded-2xl border border-ink-7">
              {d.faqs.map((f) => (
                <details key={f.question} className="group bg-white p-5 open:bg-ink-9/40">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-extrabold text-ink">
                    {f.question}
                    <span className="text-primary-600 transition-transform group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <p className="mt-2 text-sm leading-relaxed text-ink-3">{f.answer}</p>
                </details>
              ))}
            </div>
          </Container>
        </Section>
      )}

      {/* ── Nearby ───────────────────────────────────────────── */}
      {d.nearby.length > 0 && (
        <Section bg="muted" pad="md">
          <Container size="wide">
            <h2 className="text-xl font-extrabold tracking-tight text-ink">
              Other places within reach
            </h2>
            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {d.nearby.map((n) => (
                <Link
                  key={n.slug}
                  href={`/destinations/${n.slug}`}
                  className="group flex items-center gap-3 rounded-2xl border border-ink-7 bg-white p-3 transition-all hover:-translate-y-0.5 hover:border-primary-300 hover:shadow-wt-lg"
                >
                  <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-primary-100 to-accent-100">
                    {n.cover_image_url ? (
                      <Image
                        src={n.cover_image_url}
                        alt={n.cover_image_alt}
                        width={112}
                        height={112}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <MapPin className="m-4 h-6 w-6 text-primary-400" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-extrabold text-ink group-hover:text-primary-700">
                      {n.name}
                    </span>
                    <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-ink-4">
                      <MapPin className="h-3 w-3" />
                      {n.distance_from_bhubaneswar_km != null
                        ? `${n.distance_from_bhubaneswar_km} km from ${city}`
                        : kindLabel(n.kind)}
                    </span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-ink-4 group-hover:text-primary-600" />
                </Link>
              ))}
            </div>
          </Container>
        </Section>
      )}

      {/* ── Closing CTA ──────────────────────────────────────── */}
      <Section bg="gradient" pad="md">
        <Container size="lg" className="text-center">
          <h2 className="text-2xl font-black tracking-tight text-ink sm:text-3xl">
            Ready for {d.name}?
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-ink-3">
            Book a cab with a driver, take a self-drive car, or let a tour package handle
            the whole trip — all priced from the same {city} rate card.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href={cabHref}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-primary-500 via-primary-600 to-primary-800 px-6 py-3.5 text-sm font-bold text-white shadow-wt-primary transition-all hover:-translate-y-0.5"
            >
              Book a cab <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/self-drive"
              className="inline-flex items-center gap-2 rounded-xl border border-ink-7 bg-white px-6 py-3.5 text-sm font-bold text-ink-2 transition-all hover:border-primary-300 hover:text-primary-700"
            >
              <KeyRound className="h-4 w-4" /> Self-drive cars
            </Link>
            <Link
              href="/tours"
              className="inline-flex items-center gap-2 rounded-xl border border-ink-7 bg-white px-6 py-3.5 text-sm font-bold text-ink-2 transition-all hover:border-primary-300 hover:text-primary-700"
            >
              Tour packages
            </Link>
          </div>
          <p className="mt-5 text-xs text-ink-4">
            WayTero runs cabs from {BRAND.primaryCity}. Every destination here is a place we
            drive to — not a city where we claim local supply.
          </p>
        </Container>
      </Section>
    </>
  );
}
