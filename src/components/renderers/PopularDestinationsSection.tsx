import Link from "next/link";
import Image from "next/image";
import { MapPin, ImageOff } from "lucide-react";
import { Container, Section, SectionHeader, MotionGlow, MotionTilt, Carousel } from "@/components/ui";
import { MotionStaggerItem } from "@/components/ui";
import { pick, type BandTone } from "@/types/cms";
import { API_BASE } from "@/lib/apiBase";
import { slugify } from "@/lib/slug";
import { getLandingRefs } from "@/lib/landingIndex";
import { tourCityPath } from "@/lib/cityRoutes";

interface PopularDestinationsSectionProps {
  variant: Record<string, unknown>;
  /** Homepage tone, decided by HomepageServer. Defaults to this band's
   *  own literal so every other page that uses it is unchanged. */
  bg?: BandTone;
}

/** Row shape returned by GET /public/tours/popular-destinations. */
interface Destination {
  city_id: number;
  /** API field is `name` (older code expected city_name — that mismatch made
   *  links render as /tours?destination=undefined). */
  name?: string;
  city_name?: string;
  state_name?: string | null;
  package_count: number;
  image_url?: string | null;
  hero_image_url?: string | null;
}

/**
 * PopularDestinationsSection — homepage destinations grid.
 *
 * DB-driven: only cities that actually have active tour packages
 * (GET /public/tours/popular-destinations). Cards with a package image show
 * it; cities without an image render as a clean text-first card — never a
 * dark empty void. Links go to the city's tour landing page when one is
 * published, else the tours listing — never a URL that 404s.
 */
export default async function PopularDestinationsSection({ variant, bg = "white" }: PopularDestinationsSectionProps) {
  const eyebrow = pick<string>(variant, "variant_tag", pick<string>(variant, "eyebrow", "Where to next"));
  const title = pick<string>(variant, "headline", pick<string>(variant, "title", "Popular Odisha Destinations & Tour Packages"));
  const subtitle = pick<string>(variant, "subheadline", pick<string>(variant, "subtitle", "Trending spots this season — handpicked for every kind of traveler."));

  let destinations: Destination[] = [];
  try {
    const res = await fetch(`${API_BASE}/public/tours/popular-destinations`, {
      next: { revalidate: 300 },
    });
    if (res.ok) {
      const data = await res.json();
      const raw = Array.isArray(data) ? data : (data.items ?? []);
      destinations = raw as Destination[];
    }
  } catch {
    destinations = [];
  }

  // Published tour landing pages by slug — the only hrefs we may link to.
  const publishedSlugs = new Set((await getLandingRefs()).map((r) => r.slug));

  // Empty catalogue → omit the section entirely (owner rule: no
  // "coming soon" fakery for a vertical with no real supply).
  if (destinations.length === 0) return null;

  return (
    <Section bg={bg} pad="home" id="destinations" overlay="dots-faint">
      <Container size="wide">
        <SectionHeader eyebrow={eyebrow} title={title} subtitle={subtitle} accent="primary" underline animatedEyebrow scale="home" />
        <Carousel ariaLabel="Popular destinations">
          {destinations.slice(0, 8).map((d) => {
            const name = d.name ?? d.city_name ?? "";
            if (!name) return null;
            const image = d.image_url ?? d.hero_image_url ?? null;
            const tourPage = `tour-packages-in-${slugify(name)}`;
            const href = publishedSlugs.has(tourPage)
              ? `/${tourPage}`
              : tourCityPath(name);
            return (
              <MotionStaggerItem
                key={d.city_id}
                className="h-full w-[68%] min-w-[210px] max-w-[300px] shrink-0 grow snap-start sm:w-[240px]"
              >
                <MotionGlow color="primary" intensity={0.2} size={240} className="h-full rounded-2xl">
                  <MotionTilt max={3} className="h-full">
                    <Link
                      href={href}
                      /* 3:2 matches the crop admins upload for tour media
                         (admin-portal PackageEditor → 1200×800), so the
                         poster fills the card without being sliced. */
                      className="group relative block h-full aspect-[3/2] rounded-2xl overflow-hidden border border-ink-7 hover:border-primary-300 hover:shadow-wt-xl transition-all duration-500 ease-[var(--ease-wt)]"
                    >
                      {image ? (
                        <>
                          {/* ── With image: photo card ── */}
                          <Image
                            src={image}
                            /* Descriptive, not just the city name: this is the
                               anchor image for the city's tour page. */
                            alt={`${name} tour packages and sightseeing in Odisha`}
                            /* Explicit dimensions keep the fallback `src` at
                               600px. With `fill`, Next points `src` at the
                               largest 3840px candidate — real browsers pick
                               from `sizes`, but the HTML advertises a 4K
                               download for a 260px card. */
                            width={320}
                            height={213}
                            /* No `sizes`: its presence makes Next point `src`
                               at the largest 3840 candidate. Without it the
                               URL set is 600/1200 and `src` is 600 — still
                               sharp for the 260px card at 2x. */
                            className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-110"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-ink-900/85 via-ink-900/25 to-transparent" />
                          <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/70 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                          <div className="absolute top-3 right-3 z-10 inline-flex items-center px-2 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-white/90 backdrop-blur text-primary-700">
                            {d.package_count} tour{d.package_count === 1 ? "" : "s"}
                          </div>
                          <div className="absolute bottom-0 left-0 right-0 p-3 text-white">
                            <div className="text-[11px] text-white/70 mb-0.5 inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3" /> Odisha
                            </div>
                            <h3 className="text-base font-bold group-hover:text-accent-200 transition-colors">{name}</h3>
                          </div>
                        </>
                      ) : (
                        <>
                          {/* ── No image: clean text-first card (no void, no
                              fake "From ₹" or "India" filler) ── */}
                          <div aria-hidden className="absolute inset-0 bg-gradient-to-br from-primary-50 via-white to-accent-50 transition-transform duration-700 group-hover:scale-[1.03]" />
                          <div aria-hidden className="pointer-events-none absolute -top-10 -right-10 h-32 w-32 rounded-full bg-primary-500/10 blur-2xl transition-opacity duration-500 group-hover:opacity-150" />
                          <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
                            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-primary-500 via-primary-600 to-primary-800 text-white shadow-wt-primary transition-transform duration-500 group-hover:scale-110">
                              <MapPin className="h-5 w-5" />
                            </span>
                            <h3 className="mt-3 text-lg font-extrabold tracking-tight text-ink group-hover:text-primary-700 transition-colors">
                              {name}
                            </h3>
                            <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-primary-600/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-primary-700">
                              {d.package_count} tour{d.package_count === 1 ? "" : "s"}
                            </span>
                          </div>
                          {/* Hairline accent that lights on hover */}
                          <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-primary-500 via-accent-500 to-primary-500 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
                        </>
                      )}
                    </Link>
                  </MotionTilt>
                </MotionGlow>
              </MotionStaggerItem>
            );
          })}
        </Carousel>
      </Container>
    </Section>
  );
}
