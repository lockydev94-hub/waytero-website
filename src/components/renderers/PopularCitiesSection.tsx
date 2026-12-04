import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Building2, MapPin } from "lucide-react";
import { Container, Section, SectionHeader, MotionGlow } from "@/components/ui";
import { MotionStagger, MotionStaggerItem } from "@/components/ui";
import { pick, type BandTone } from "@/types/cms";
import { API_BASE } from "@/lib/apiBase";
import { getLandingRefs, type LandingRef } from "@/lib/landingIndex";
import { cabPricesPath } from "@/lib/cityRoutes";

/* ============================================================
   WayTero — homepage "Popular Cities" band

   Data source: GET /public/cab/cities — only cities that are active and
   can actually quote a cab (vehicle_count > 0) are listed. Each card now
   carries the city's thumbnail (published city landing page banner, else the
   city's first tour photo), with a gradient fallback when neither exists —
   never a broken image. A card links to that city's published landing page,
   or to the tours list filtered to the city when none exists, so it never
   points at a 404.
   ============================================================ */

interface PublicCity {
  id: number;
  name: string;
  state_name?: string | null;
  vehicle_count?: number;
  image_url?: string | null;
}

/** Which published page best represents a city — hub first, then cabs. */
const PAGE_PREFERENCE: LandingRef["page_type"][] = ["CITY_HUB", "CITY_CABS", "CITY_TOURS", "CITY_HOTELS"];

function cityHref(refs: LandingRef[], city: PublicCity): string {
  const key = city.name.trim().toLowerCase();
  const forCity = refs.filter((r) => r.scope?.kind === "city" && r.scope.display_name?.trim().toLowerCase() === key);
  for (const pageType of PAGE_PREFERENCE) {
    const hit = forCity.find((r) => r.page_type === pageType);
    if (hit) return `/${hit.slug}`;
  }
  // No published landing page for this city yet. Its canonical cab price
  // list still means what the card says, and it is a real path URL.
  return cabPricesPath(city.name);
}

export default async function PopularCitiesSection({
  variant,
  bg = "muted",
}: {
  variant: Record<string, unknown>;
  bg?: BandTone;
}) {
  const eyebrow = pick<string>(variant, "variant_tag", "We operate here");
  const title = pick<string>(variant, "headline", "Cities Where We Operate Cab & Tour Services");
  const subtitle = pick<string>(
    variant,
    "subheadline",
    "Cities where WayTero has bookable supply today.",
  );

  let cities: PublicCity[] = [];
  try {
    const res = await fetch(`${API_BASE}/public/cab/cities`, { next: { revalidate: 300 } });
    if (res.ok) {
      const data = (await res.json()) as unknown;
      const raw = Array.isArray(data) ? data : ((data as { items?: PublicCity[] })?.items ?? []);
      cities = (raw as PublicCity[]).filter((c) => !!c?.name && Number(c.vehicle_count ?? 0) > 0);
    }
  } catch {
    cities = [];
  }

  const refs = await getLandingRefs();
  // No city with supply → omit the band rather than list places we cannot
  // serve (owner rule).
  if (cities.length === 0) return null;

  return (
    <Section bg={bg} pad="home" id="cities" overlay="grid-faint">
      <Container size="wide">
        <SectionHeader eyebrow={eyebrow} title={title} subtitle={subtitle} accent="primary" underline animatedEyebrow scale="home" />
        <MotionStagger className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {cities.slice(0, 8).map((c) => (
            <MotionStaggerItem key={c.id} className="h-full">
              <MotionGlow color="primary" intensity={0.14} size={220} className="h-full rounded-2xl">
                <Link
                  href={cityHref(refs, c)}
                  className="group relative flex aspect-[4/3] h-full flex-col justify-end overflow-hidden rounded-2xl border border-ink-7 transition-all duration-500 ease-[var(--ease-wt)] hover:-translate-y-0.5 hover:border-primary-300 hover:shadow-wt-xl"
                >
                  {c.image_url ? (
                    <Image
                      src={c.image_url}
                      alt={`${c.name} cab and tour services`}
                      width={480}
                      height={360}
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                      className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-110"
                    />
                  ) : (
                    <div
                      aria-hidden
                      className="absolute inset-0 bg-gradient-to-br from-primary-100 via-white to-accent-100"
                    />
                  )}
                  <div
                    aria-hidden
                    className="absolute inset-0 bg-gradient-to-t from-ink-900/85 via-ink-900/25 to-transparent"
                  />
                  <div className="relative z-10 p-4 text-white">
                    <div className="flex items-center gap-2">
                      <span className="grid h-7 w-7 place-items-center rounded-full bg-white/15 backdrop-blur">
                        <Building2 className="h-3.5 w-3.5" />
                      </span>
                      <span className="text-base font-extrabold tracking-tight">{c.name}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      {c.state_name ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-white/75">
                          <MapPin className="h-3 w-3" /> {c.state_name}
                        </span>
                      ) : (
                        <span />
                      )}
                      <ArrowRight className="h-4 w-4 text-white/60 transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
                    </div>
                  </div>
                </Link>
              </MotionGlow>
            </MotionStaggerItem>
          ))}
        </MotionStagger>
      </Container>
    </Section>
  );
}
