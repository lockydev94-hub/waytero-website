import type { MetadataRoute } from "next";

// ============================================================
// WayTero sitemap — complete canonical URL inventory, all DB-driven.
//
// Families (each only when the DB actually has data):
//   /                        — homepage
//   /cabs, /hotels, /tours, /blog + company pages
//   /cabs/{local,airport,…}  — one page per trip type with active pricing
//   /cabs/routes             — the inter-city corridors hub
//   /cabs/routes/{slug}      — one page per published route
//   /{landing slug}          — city hubs + city/state service pages
//                              (the [slug] engine's published rows)
//   /hotels/{slug}           — partner-added hotels
//   /tours/{slug}            — partner/admin tour packages (clean slugs)
//   /blog/{slug}             — published articles
//
// Never included: login/register/account/api/track/admin or empty sections.
// The retired /destinations/{city} and /hotels/city/{city} families are gone —
// they 301 to the landing slugs now (next.config.ts), and 301s in a sitemap
// are a crawl smell.
// ============================================================

import { API_BASE } from "@/lib/apiBase";
import { getLandingRefs } from "@/lib/landingIndex";
import { getAvailability, serviceVisible } from "@/lib/availability";
import { getPageBody } from "@/lib/pageBody";
import { TRIP_SLUGS } from "@/lib/cabTrips";
import { categorySlug } from "@/lib/cabFleet";
import { citySlug } from "@/lib/citySlug";
import { cityTourContent } from "@/lib/cityTourContent";

// Regenerate periodically rather than only at build time: a page published
// from the admin goes live immediately (the [slug] engine renders on demand),
// so a sitemap frozen at build time would keep omitting it until the next
// deploy — the exact gap that makes a published page wait to be crawled.
export const revalidate = 900;

const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://waytero.com";

/** A stable <lastmod> for URLs whose copy is code-authored or whose date we do
 *  not track (hubs, trip types, price lists, car models, routes).
 *
 *  These entries used `new Date()`, so every URL's lastmod equalled the moment
 *  the sitemap was regenerated — and it regenerates every 15 minutes. Google
 *  treats a lastmod that changes without the page changing as noise and starts
 *  ignoring the field, which costs us the crawl-priority signal that makes a
 *  genuinely updated page recrawl quickly. Bump this date in the same change
 *  that edits a static page's copy. Rows that carry a real updated_at (landing
 *  pages, hotels, tours, blog posts) keep using it. */
const SITE_UPDATED = new Date("2026-11-29T00:00:00.000Z");

interface HotelRow {
  slug?: string | null;
  updated_at?: string | null;
}
interface TourRow {
  slug: string;
  updated_at?: string | null;
  city_id?: number | null;
  city_name?: string | null;
  primary_image_url?: string | null;
  media?: Array<{ media_url?: string | null; is_primary?: boolean | null }> | null;
}
interface BlogRow {
  slug: string;
  updated_at?: string | null;
  published_at?: string | null;
}
interface TripTypeRow {
  code: string;
}
interface RouteRow {
  slug: string;
}
interface HotelCityRow {
  name: string;
  hotel_count?: number;
}
interface TourDestinationRow {
  city_id?: number;
  name?: string;
  city_name?: string;
  package_count?: number;
}

/** Pages whose body an admin authors in Website → Pages. A slug that has no
 *  published row is not crawled — the URL still serves the built-in copy, but
 *  the admin has not stood behind a body for it. `down` (API unreachable at
 *  build time) is kept, because the page is genuinely up on the copy shipped
 *  with the site. `/security` is absent: its content is code, not a body. */
const BODY_PAGES: { slug: string; path: string; priority: number }[] = [
  { slug: "refund", path: "/refund", priority: 0.6 },
  { slug: "booking-instructions", path: "/booking-instructions", priority: 0.6 },
  { slug: "terms", path: "/terms", priority: 0.5 },
  { slug: "privacy", path: "/privacy", priority: 0.5 },
  { slug: "cookies", path: "/cookies", priority: 0.4 },
  { slug: "safety", path: "/safety", priority: 0.5 },
  { slug: "support", path: "/support", priority: 0.5 },
  { slug: "careers", path: "/careers", priority: 0.4 },
  { slug: "press", path: "/press", priority: 0.4 },
];

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { next: { revalidate: 3600 } });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

const day = (d?: string | null) => (d ? new Date(d) : new Date());

/** Image URLs for the sitemap's <image:image> extension.
 *
 *  Google uses a sitemap image from another domain only when that domain is
 *  verified in Search Console, and `res.cloudinary.com` is not ours to verify.
 *  So Cloudinary photos are re-advertised on our own host through the `/img`
 *  pass-through, which serves the identical bytes on a clean path.
 *
 *  That route exists because the obvious alternative — Next's optimizer,
 *  `/_next/image?url=…&w=1200&q=75` — puts a bare `&` inside <image:loc>.
 *  Next writes image URLs into the sitemap verbatim, never XML-escaping them,
 *  so the query string makes the document malformed and Search Console
 *  refuses to read the whole file (\"XML Parsing Error: not well-formed\").
 *  No query string, no escaping problem. Bundled /assets files are already
 *  same-domain and pass through untouched. */
const CLOUDINARY = /^https:\/\/res\.cloudinary\.com\/([^/]+)\/image\/upload\/(.+)$/i;

const imageLocs = (...raws: Array<string | null | undefined>): string[] => {
  const seen = new Set<string>();
  for (const raw of raws) {
    if (!raw) continue;
    // Sitemap locations are plain URLs: never carry a query or fragment over,
    // since anything after `?` needs escaping the generator does not do.
    const clean = raw.split(/[?#]/)[0];
    const cloud = CLOUDINARY.exec(clean);
    if (cloud) {
      seen.add(`${appUrl}/img/${cloud[1]}/${cloud[2]}`);
      continue;
    }
    seen.add(
      /^https?:\/\//i.test(clean)
        ? clean
        : `${appUrl}${clean.startsWith("/") ? "" : "/"}${clean}`,
    );
  }
  return [...seen];
};

/** The photo a tour package leads with — the same one its detail page and
 *  og:image use, so the sitemap never advertises an image the page lacks. */
const tourImage = (t: TourRow): string[] =>
  imageLocs(
    t.primary_image_url ??
      t.media?.find((m) => m.is_primary)?.media_url ??
      t.media?.[0]?.media_url,
  );

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Hidden verticals (disabled or zero supply) are 404 site-wide, so they
  // must not appear in the sitemap either — a crawled 404 wastes budget and
  // re-teaches Google URLs we no longer serve.
  const av = await getAvailability();
  const cabVisible = serviceVisible(av, "CAB");
  const hotelVisible = serviceVisible(av, "HOTEL");
  const tourVisible = serviceVisible(av, "TOUR");
  // One crawl-index read, reused by the landing and city-path sections below.
  const landingRefs = await getLandingRefs();
  const hasCityLanding = (type: string, city: string) =>
    landingRefs.some(
      (r) =>
        r.page_type === type &&
        r.scope.kind === "city" &&
        citySlug(r.scope.display_name) === citySlug(city),
    );

  const staticUrls: MetadataRoute.Sitemap = [
    { url: appUrl, lastModified: SITE_UPDATED, changeFrequency: "daily", priority: 1 },
    // `/cabs/prices` is not listed: it renders the serviced city's card and
    // canonicalises to /cabs/prices/{city}, which the city block below adds.
    ...(cabVisible
      ? [
          { url: `${appUrl}/cabs`, lastModified: SITE_UPDATED, changeFrequency: "daily" as const, priority: 0.9 },
          { url: `${appUrl}/self-drive`, lastModified: SITE_UPDATED, changeFrequency: "daily" as const, priority: 0.9 },
          // The index of every place page — the crawl path that makes the
          // individual PLACE_CABS pages two clicks from the homepage.
          ...(landingRefs.some((r) => r.page_type === "PLACE_CABS")
            ? [{ url: `${appUrl}/places`, lastModified: SITE_UPDATED, changeFrequency: "weekly" as const, priority: 0.8 }]
            : []),
        ]
      : []),
    ...(hotelVisible ? [{ url: `${appUrl}/hotels`, lastModified: SITE_UPDATED, changeFrequency: "daily" as const, priority: 0.9 }] : []),
    ...(tourVisible ? [{ url: `${appUrl}/tours`, lastModified: SITE_UPDATED, changeFrequency: "daily" as const, priority: 0.8 }] : []),
    { url: `${appUrl}/blog`, lastModified: SITE_UPDATED, changeFrequency: "weekly", priority: 0.7 },
    { url: `${appUrl}/about`, lastModified: SITE_UPDATED, changeFrequency: "monthly", priority: 0.5 },
    { url: `${appUrl}/partner`, lastModified: SITE_UPDATED, changeFrequency: "monthly", priority: 0.6 },
    { url: `${appUrl}/contact`, lastModified: SITE_UPDATED, changeFrequency: "monthly", priority: 0.4 },
    { url: `${appUrl}/feedback`, lastModified: SITE_UPDATED, changeFrequency: "monthly", priority: 0.4 },
    // Code-authored, so nothing to gate them on: /security is the same four
    // sections on every deploy, and /sitemap is the human-readable index.
    { url: `${appUrl}/security`, lastModified: SITE_UPDATED, changeFrequency: "monthly", priority: 0.5 },
    { url: `${appUrl}/sitemap`, lastModified: SITE_UPDATED, changeFrequency: "monthly", priority: 0.3 },
  ];

  // ── Admin-authored page bodies (see BODY_PAGES) ──
  const bodyEntries = await Promise.all(
    BODY_PAGES.map(async (p) => ({ ...p, state: await getPageBody(p.slug) })),
  );
  const bodyUrls: MetadataRoute.Sitemap = bodyEntries
    .filter((e) => e.state.kind !== "none")
    .map((e) => {
      const state = e.state;
      return {
        url: `${appUrl}${e.path}`,
        lastModified:
          state.kind === "db" ? day(state.body.updated_at) : SITE_UPDATED,
        changeFrequency: "monthly" as const,
        priority: e.priority,
      };
    });

  // ── Cab trip-type pages (only types with ≥1 active pricing rule) ──
  const tripTypes = cabVisible
    ? await fetchJson<TripTypeRow[]>(`${API_BASE}/public/cab/trip-types`)
    : null;
  // City-specific price lists — only for cities that have their OWN rate card.
  // A city on the platform-default card renders the same table as every other
  // city with the name swapped, so those URLs are noindex (see
  // /cabs/prices/[city]) and must not be advertised here either.
  const cabCities = cabVisible
    ? await fetchJson<{ id: number; name: string }[]>(`${API_BASE}/public/cab/cities`)
    : null;
  const ownCardCities: { id: number; name: string }[] = [];
  for (const c of cabCities ?? []) {
    if (!c.name) continue;
    const card = await fetchJson<{ classes?: { rate_source?: string }[] }>(
      `${API_BASE}/public/cab/cities/${c.id}/price-list`,
    );
    if (card?.classes?.some((k) => k.rate_source === "CITY")) ownCardCities.push(c);
  }
  const cityPriceUrls: MetadataRoute.Sitemap = ownCardCities.map((c) => ({
    url: `${appUrl}/cabs/prices/${citySlug(c.name)}`,
    lastModified: SITE_UPDATED,
    changeFrequency: "weekly" as const,
    priority: 0.7,
  }));

  // One page per listed car. The master holds the car's SEO fields; the
  // page itself is priced by the class card, so all cars are indexable even
  // before a photo is uploaded.
  const cabModelRows = cabVisible
    ? await fetchJson<
        { slug: string; category_name?: string | null }[]
      >(`${API_BASE}/public/cab/models`)
    : null;
  const modelUrls: MetadataRoute.Sitemap = (cabModelRows ?? [])
    .filter((m) => m.slug)
    .map((m) => ({
      url: `${appUrl}/cabs/cars/${m.slug}`,
      lastModified: SITE_UPDATED,
      changeFrequency: "weekly" as const,
      priority: 0.72,
    }));

  // The fleet hub and one landing page per vehicle category the master prices.
  // Category slugs are derived the same way the pages derive them, from the
  // category names the models report — no second list to keep in sync.
  const fleetCategorySlugs = new Set(
    (cabModelRows ?? [])
      .map((m) => m.category_name)
      .filter((name): name is string => Boolean(name))
      .map((name) => categorySlug(name))
      .filter(Boolean),
  );
  // Active categories the card does not price still have a per-km landing
  // page (the one the results page links to), so they belong here too.
  const vehicleCategoryRows = cabVisible
    ? await fetchJson<{ category_name?: string | null }[]>(
        `${API_BASE}/public/cab/vehicle-categories`,
      )
    : null;
  for (const c of vehicleCategoryRows ?? []) {
    if (!c.category_name) continue;
    const slug = categorySlug(c.category_name);
    if (slug) fleetCategorySlugs.add(slug);
  }
  const fleetUrls: MetadataRoute.Sitemap = cabVisible
    ? [
        {
          url: `${appUrl}/cabs/cars`,
          lastModified: SITE_UPDATED,
          changeFrequency: "weekly" as const,
          priority: 0.78,
        },
        ...Array.from(fleetCategorySlugs).map((slug) => ({
          url: `${appUrl}/cabs/cars/category/${slug}`,
          lastModified: SITE_UPDATED,
          changeFrequency: "weekly" as const,
          priority: 0.75,
        })),
      ]
    : [];

  // Self-drive cars are a separate catalogue with their own page per car.
  const selfDriveRows = cabVisible
    ? await fetchJson<{ slug: string }[]>(`${API_BASE}/public/self-drive/cars`)
    : null;
  const selfDriveUrls: MetadataRoute.Sitemap = (selfDriveRows ?? [])
    .filter((c) => c.slug)
    .map((c) => ({
      url: `${appUrl}/self-drive/cars/${c.slug}`,
      lastModified: SITE_UPDATED,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    }));

  const tripUrls: MetadataRoute.Sitemap = (tripTypes ?? [])
    .map((t) => TRIP_SLUGS[t.code])
    .filter(Boolean)
    .map((slug) => ({
      url: `${appUrl}/cabs/${slug}`,
      lastModified: SITE_UPDATED,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    }));

  // ── Cab route pages — the corridors hub plus one page per published
  // route. The routes list is small and admin-authored, so it is paged
  // through in one-shot 60s rather than a deep crawl.
  const routeRows: RouteRow[] = [];
  if (cabVisible) {
    for (let offset = 0; offset < 300; offset += 60) {
      const data = await fetchJson<{ items: RouteRow[] }>(
        `${API_BASE}/public/routes?limit=60&offset=${offset}`,
      );
      const items = data?.items ?? [];
      routeRows.push(...items);
      if (items.length < 60) break;
    }
  }
  const routeUrls: MetadataRoute.Sitemap = [
    ...(cabVisible
      ? [{ url: `${appUrl}/cabs/routes`, lastModified: SITE_UPDATED, changeFrequency: "daily" as const, priority: 0.8 }]
      : []),
    ...routeRows
      .filter((r) => r.slug)
      .map((r) => ({
        url: `${appUrl}/cabs/routes/${r.slug}`,
        lastModified: SITE_UPDATED,
        changeFrequency: "weekly" as const,
        priority: 0.7,
      })),
  ];

  // ── Landing pages — city hubs (0.85), place cab pages (0.82), vertical
  // pages (0.8). The refs endpoint already filters to published, in-window
  // rows; pages of hidden verticals are dropped here. ──
  const landingUrls: MetadataRoute.Sitemap = landingRefs
    .filter((r) =>
      r.page_type === "PLACE_CABS"
        ? cabVisible
        : r.service_type === "CAB"
          ? cabVisible
          : r.service_type === "HOTEL"
            ? hotelVisible
            : r.service_type === "TOUR"
              ? tourVisible
              : true,
    )
    .map((r) => ({
      url: `${appUrl}/${r.slug}`,
      lastModified: day(r.updated_at),
      changeFrequency: "weekly" as const,
      priority:
        r.page_type === "CITY_HUB"
          ? 0.85
          : r.page_type === "PLACE_CABS" || r.page_type === "CITY_CAR_RENTAL"
            ? 0.82
            : 0.8,
    }));

  // ── City hotel and tour pages that have no published editorial landing
  // page yet. The path route is the canonical fallback; once an admin
  // publishes `/hotel-booking-in-{city}` it takes over and the fallback is
  // omitted from the sitemap (the route 308s to the landing page). ──
  const hotelCityRaw = hotelVisible
    ? await fetchJson<HotelCityRow[] | { items?: HotelCityRow[] }>(
        `${API_BASE}/public/hotel/cities`,
      )
    : null;
  const hotelCityRows = Array.isArray(hotelCityRaw)
    ? hotelCityRaw
    : hotelCityRaw?.items ?? [];
  const hotelCityUrls: MetadataRoute.Sitemap = hotelCityRows
    .filter(
      (c) =>
        c.name &&
        Number(c.hotel_count ?? 0) > 0 &&
        !hasCityLanding("CITY_HOTELS", c.name),
    )
    .map((c) => ({
      url: `${appUrl}/hotels/in/${citySlug(c.name)}`,
      lastModified: SITE_UPDATED,
      changeFrequency: "weekly" as const,
      priority: 0.75,
    }));

  // ── Tour packages (clean SEO slugs) + blog posts. Fetched before the city
  // tour pages so those can list the photos their grids actually render. ──
  const [tours, blogs] = await Promise.all([
    tourVisible
      ? fetchJson<{ items: TourRow[] }>(`${API_BASE}/public/tours/packages?page_size=48`).then(
          (data) => data?.items ?? [],
        )
      : Promise.resolve([] as TourRow[]),
    fetchJson<{ data: BlogRow[] }>(`${API_BASE}/public/blog?per_page=50`).then(
      (data) => data?.data ?? [],
    ),
  ]);

  // Images per city, so a /tours/in/{city} page lists the photos it actually
  // renders rather than nothing at all.
  const cityTourImages = new Map<string, string[]>();
  for (const t of tours) {
    if (!t.city_name) continue;
    const key = citySlug(t.city_name);
    const imgs = tourImage(t);
    if (!imgs.length) continue;
    const list = cityTourImages.get(key) ?? [];
    if (list.length < 4) list.push(...imgs.slice(0, 1));
    cityTourImages.set(key, list);
  }

  const tourDestinationRows = tourVisible
    ? await fetchJson<{ items?: TourDestinationRow[] } | TourDestinationRow[]>(
        `${API_BASE}/public/tours/popular-destinations`,
      )
    : null;
  const tourCityUrls: MetadataRoute.Sitemap = (
    Array.isArray(tourDestinationRows)
      ? tourDestinationRows
      : tourDestinationRows?.items ?? []
  )
    .map((d) => ({
      name: d.city_name ?? d.name ?? "",
      count: Number(d.package_count ?? 0),
    }))
    .filter(
      (d) =>
        d.name &&
        d.count > 0 &&
        // A city tour page without editorial copy is noindexed by the route,
        // so listing it here would only teach Google about a URL it is told
        // to ignore.
        Boolean(cityTourContent(citySlug(d.name))) &&
        !hasCityLanding("CITY_TOURS", d.name),
    )
    .map((d) => ({
      url: `${appUrl}/tours/in/${citySlug(d.name)}`,
      lastModified: SITE_UPDATED,
      changeFrequency: "weekly" as const,
      priority: 0.75,
      images: cityTourImages.get(citySlug(d.name)) ?? [],
    }));

  // ── Hotels (partner-added; page through the search feed) ──
  const hotelRows: HotelRow[] = [];
  if (hotelVisible) {
    for (let page = 1; page <= 10; page++) {
      const data = await fetchJson<{ items: HotelRow[] }>(
        `${API_BASE}/public/hotel/search?page=${page}&page_size=50`,
      );
      const items = data?.items ?? [];
      if (items.length === 0) break;
      hotelRows.push(...items);
    }
  }
  const hotelUrls: MetadataRoute.Sitemap = hotelRows
    .filter((h) => h.slug)
    .map((h) => ({
      url: `${appUrl}/hotels/${h.slug}`,
      lastModified: day(h.updated_at),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    }));

  const tourUrls: MetadataRoute.Sitemap = tours
    .filter((t) => t.slug)
    .map((t) => ({
      url: `${appUrl}/tours/${t.slug}`,
      lastModified: day(t.updated_at),
      changeFrequency: "weekly" as const,
      priority: 0.7,
      images: tourImage(t),
    }));

  const blogUrls: MetadataRoute.Sitemap = blogs
    .filter((b) => b.slug)
    .map((b) => ({
      url: `${appUrl}/blog/${b.slug}`,
      lastModified: day(b.updated_at ?? b.published_at),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    }));

  // ── Destinations (migration 0119) ──
  // The hub plus one URL per published place. Listing only pages the API
  // actually serves keeps unpublished drafts out of the crawl index.
  const destinationFeed = await fetchJson<{
    items: Array<{ slug: string; cover_image_url?: string | null }>;
  }>(`${API_BASE}/public/destinations`);
  const destinationRows = destinationFeed?.items ?? [];
  const destinationUrls: MetadataRoute.Sitemap =
    destinationRows.length === 0
      ? []
      : [
          {
            url: `${appUrl}/destinations`,
            lastModified: SITE_UPDATED,
            changeFrequency: "weekly" as const,
            priority: 0.85,
          },
          ...destinationRows
            .filter((d) => d.slug)
            .map((d) => ({
              url: `${appUrl}/destinations/${d.slug}`,
              lastModified: SITE_UPDATED,
              changeFrequency: "weekly" as const,
              priority: 0.8,
              images: d.cover_image_url ? [d.cover_image_url] : [],
            })),
        ];

  return [
    ...staticUrls,
    ...bodyUrls,
    ...tripUrls,
    ...cityPriceUrls,
    ...fleetUrls,
    ...modelUrls,
    ...selfDriveUrls,
    ...routeUrls,
    ...destinationUrls,
    ...landingUrls,
    ...hotelCityUrls,
    ...tourCityUrls,
    ...hotelUrls,
    ...tourUrls,
    ...blogUrls,
  ];
}
