// ============================================================
// cabFleet — the cab master, grouped the way the website lists it.
//
// The public price list already prices every rate class and names the cars
// inside it. These helpers turn that one payload into (a) a category-first
// fleet view and (b) the detail shape one car's page renders, so the cards,
// the category pages and the car page can never disagree about a fare.
//
// Prices always come from the class card. A car never carries its own figure.
// ============================================================

import { API_BASE } from "@/lib/apiBase";
import { fetchCabCities, pickCabCity } from "@/lib/cabCity";
import { fetchGuestReviews, type ReviewSummary } from "@/lib/reviews";
import {
  fetchCabPriceList,
  inr,
  type CabPriceClass,
  type CabPriceList,
  type CabPriceModel,
  type CabPricePackage,
} from "./cabPrices";

export interface SelfDriveMatch {
  id: number;
  name: string;
  slug: string;
  per_day_price: number;
  security_deposit: number;
  seating_capacity: number | null;
  transmission: string;
  fuel_type: string | null;
  image_url: string | null;
  features: string[];
  city_name: string | null;
  vehicle_count: number;
}

export interface CabModelDetail {
  city_id: number;
  city_name: string;
  state_name: string | null;
  model: CabPriceModel;
  vehicle_class: string;
  vehicle_label: string;
  category_id: number;
  category_name: string;
  category_image_url: string | null;
  category_icon_url: string | null;
  packages: CabPricePackage[];
  rental_types: string[];
  rate_source: "CITY" | "PLATFORM";
  fare_from: string | number | null;
  siblings: CabPriceModel[];
  self_drive_enabled: boolean;
  self_drive: SelfDriveMatch | null;
}

/** One car inside a category, with the class that prices it. */
export interface FleetCar {
  model: CabPriceModel;
  cls: CabPriceClass;
  /** Cheapest package on the class card, the "from" price of this car. */
  from: number | null;
}

export interface FleetCategory {
  id: number;
  name: string;
  slug: string;
  seats: number | null;
  image_url: string | null;
  icon_url: string | null;
  classes: CabPriceClass[];
  cars: FleetCar[];
  fare_from: number | null;
}

// Acronyms the catalogue stores in caps and that must not be title-cased.
const CATEGORY_ACRONYMS: Record<string, string> = {
  MUV: "MUV",
  SUV: "SUV",
  AC: "AC",
};

/**
 * Display name for a vehicle category. Some rows hold an enum code
 * (`TEMPO_TRAVELLER`), others a proper name (`AC Bus 2/2 Pushback 40+D`);
 * only the enum-shaped ones are prettified, so an admin's own spelling is
 * never rewritten.
 */
export function categoryLabel(name: string): string {
  if (!name) return "";
  if (!name.includes("_") && name !== name.toUpperCase()) return name;
  return name
    .split("_")
    .filter(Boolean)
    .map(
      (word) =>
        CATEGORY_ACRONYMS[word] ??
        word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
    )
    .join(" ");
}

/** URL spelling of a vehicle category ("Tempo Traveller" → "tempo-traveller"). */
export function categorySlug(name: string): string {
  return (name || "")
    .toLowerCase()
    .replace(/\+/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function minPackagePrice(packages: CabPricePackage[]): number | null {
  const prices = packages
    .map((p) => Number(p.price))
    .filter((n) => Number.isFinite(n));
  return prices.length ? Math.min(...prices) : null;
}

/** The package a "from" price belongs to: the cheapest printed row. The
 *  homepage card quotes this package's own hours and kilometres beside the
 *  figure, so the inclusion line can never describe a different product. */
export function cheapestPackage(
  packages: CabPricePackage[],
): CabPricePackage | null {
  let best: CabPricePackage | null = null;
  for (const p of packages) {
    const price = Number(p.price);
    if (!Number.isFinite(price)) continue;
    if (!best || price < Number(best.price)) best = p;
  }
  return best;
}

/** The published card, re-grouped by vehicle category. */
export function buildFleet(list: CabPriceList): FleetCategory[] {
  const byCategory = new Map<number, FleetCategory>();
  for (const cls of list.classes) {
    const entry =
      byCategory.get(cls.vehicle_category_id) ??
      ({
        id: cls.vehicle_category_id,
        name: categoryLabel(cls.category_name),
        slug: categorySlug(cls.category_name),
        seats: null,
        image_url: cls.image_url,
        icon_url: cls.icon_url ?? null,
        classes: [],
        cars: [],
        fare_from: null,
      } satisfies FleetCategory);
    entry.classes.push(cls);
    entry.seats = Math.max(
      entry.seats ?? 0,
      cls.seating_capacity ?? 0,
    ) || null;
    entry.image_url = entry.image_url ?? cls.image_url;
    entry.icon_url = entry.icon_url ?? cls.icon_url ?? null;
    for (const model of cls.models ?? []) {
      entry.cars.push({
        model,
        cls,
        from: minPackagePrice(cls.packages),
      });
    }
    byCategory.set(cls.vehicle_category_id, entry);
  }
  return Array.from(byCategory.values())
    .map((c) => {
      c.cars.sort(
        (a, b) =>
          (a.from ?? Infinity) - (b.from ?? Infinity) ||
          a.model.display_order - b.model.display_order ||
          a.model.name.localeCompare(b.model.name),
      );
      const froms = [
        ...c.cars.map((car) => car.from),
        ...c.classes.map((cls) => minPackagePrice(cls.packages)),
      ].filter((n): n is number => n != null);
      c.fare_from = froms.length ? Math.min(...froms) : null;
      return c;
    })
    .sort((a, b) => (a.fare_from ?? Infinity) - (b.fare_from ?? Infinity));
}

export function findCategoryBySlug(
  list: CabPriceList,
  slug: string,
): FleetCategory | null {
  return buildFleet(list).find((c) => c.slug === slug) ?? null;
}

/** An active vehicle category, as inventory sees it — including categories
 *  the published card does not price (they are sold per kilometre). */
export interface VehicleCategoryRow {
  id: number;
  category_name: string;
  seating_capacity: number | null;
  luggage_capacity: number | null;
  image_url: string | null;
  icon_url: string | null;
}

/** One per-km fare row from the fare matrix. */
export interface FleetPerKmRow {
  vehicle_category_id: number;
  vehicle_category: string;
  seats: number | null;
  luggage: number | null;
  trip_type: string;
  base_fare: number;
  per_km_rate: number;
  minimum_km: number;
  sample_distance_km: number;
  estimated_total: number;
  source: string;
}

export async function fetchVehicleCategories(): Promise<VehicleCategoryRow[]> {
  try {
    const res = await fetch(`${API_BASE}/public/cab/vehicle-categories`, {
      next: { revalidate: 900 },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as VehicleCategoryRow[];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/** Per-km pricing for a city. Used only for categories the card does not
 *  sell as a package, so their landing page still quotes a real fare. */
export async function fetchFareMatrix(
  cityId: number,
): Promise<FleetPerKmRow[]> {
  try {
    const res = await fetch(
      `${API_BASE}/public/cab/cities/${cityId}/fare-matrix?distance_km=10`,
      { next: { revalidate: 900 } },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { rows?: FleetPerKmRow[] };
    return data.rows ?? [];
  } catch {
    return [];
  }
}

/**
 * Approved guest reviews for one cab category or one car model. Returns
 * null when the database holds none — callers must not render an empty
 * rating. Thin cab-flavoured alias over the shared reviews helper.
 */
export type CabReviewSummary = ReviewSummary;

export async function fetchCabReviews(params: {
  cityId?: number;
  categoryId?: number;
  modelId?: number;
  limit?: number;
}): Promise<CabReviewSummary | null> {
  return fetchGuestReviews(params);
}

/** Price label used in titles, cards and JSON-LD. */
export function fromLabel(detail: CabModelDetail): string | null {
  const n = Number(detail.fare_from);
  return Number.isFinite(n) ? inr(n) : null;
}

/**
 * One car's page data. Returns null when the backend is unreachable or the
 * car has no published card row (the route then 404s rather than quoting an
 * invented fare).
 */
export async function fetchCabModelDetail(
  slug: string,
  cityId: number,
): Promise<CabModelDetail | null> {
  try {
    const res = await fetch(
      `${API_BASE}/public/cab/models/${encodeURIComponent(slug)}?city_id=${cityId}`,
      { next: { revalidate: 900 } },
    );
    if (!res.ok) return null;
    return (await res.json()) as CabModelDetail;
  } catch {
    return null;
  }
}

export interface FleetRouteRow {
  slug: string;
  origin_label: string;
  destination_label: string;
  distance_km: number | string;
  starting_fare: number | null;
}

/** Active corridors a car page can suggest, priced "from" by the card. */
export async function fetchFleetRoutes(
  cityName: string,
): Promise<FleetRouteRow[]> {
  try {
    const [routesRes, faresRes] = await Promise.all([
      fetch(`${API_BASE}/public/routes?limit=60`, {
        next: { revalidate: 900 },
      }),
      fetch(`${API_BASE}/public/routes/fares`, { next: { revalidate: 900 } }),
    ]);
    if (!routesRes.ok) return [];
    const routes = (await routesRes.json()) as {
      items?: Array<{
        slug: string;
        origin_label: string;
        destination_label: string;
        distance_km: number | string;
      }>;
    };
    const fares = faresRes.ok
      ? ((await faresRes.json()) as {
          items?: Array<{ slug: string; starting_fare: number | null }>;
        })
      : { items: [] };
    const fareBySlug = new Map(
      (fares.items ?? []).map((f) => [f.slug, f.starting_fare]),
    );
    const city = cityName.toLowerCase();
    return (routes.items ?? [])
      .filter((r) => (r.origin_label ?? "").toLowerCase().includes(city))
      .map((r) => ({
        slug: r.slug,
        origin_label: r.origin_label,
        destination_label: r.destination_label,
        distance_km: r.distance_km,
        starting_fare: fareBySlug.get(r.slug) ?? null,
      }))
      .filter((r) => r.starting_fare != null)
      .slice(0, 6);
  } catch {
    return [];
  }
}

export interface FleetTourRow {
  id: number;
  slug: string;
  package_name: string;
  duration_days: number;
  duration_nights: number;
  starting_price: number | null;
}

/** A car on the homepage band: the model, the class that prices it, and the
 *  exact cheapest package the card's "from" figure belongs to. */
export interface HomepageFleetCar {
  model: CabPriceModel;
  cls: CabPriceClass;
  package: CabPricePackage;
  from: number;
}

export interface HomepageFleet {
  cityId: number;
  cityName: string;
  cars: HomepageFleetCar[];
}

/**
 * The homepage showcase: one real car per vehicle category first (so a sedan,
 * an MUV, an SUV and a tempo traveller are all represented), then the
 * cheapest remaining cars if the city prices fewer categories than `limit`.
 *
 * Every value is read from the published card — no marketing-only defaults.
 * Returns null when the fleet cannot be read, so the band is omitted rather
 * than painted with invented fares.
 */
export async function fetchHomepageFleet(
  limit = 6,
): Promise<HomepageFleet | null> {
  const cities = await fetchCabCities();
  const city = pickCabCity(cities);
  if (!city) return null;
  const list = await fetchCabPriceList(city.id);
  if (!list) return null;

  const toCard = (car: FleetCar): HomepageFleetCar | null => {
    const pkg = cheapestPackage(car.cls.packages);
    if (!pkg) return null;
    const price = Number(pkg.price);
    if (!Number.isFinite(price)) return null;
    return { model: car.model, cls: car.cls, package: pkg, from: price };
  };

  const picked = new Map<number, HomepageFleetCar>();
  const fleet = buildFleet(list);
  for (const category of fleet) {
    // A featured model is the operator's own pick for the category; otherwise
    // the cheapest listed car keeps the "from" promise.
    const favourite =
      category.cars.find((car) => car.model.is_featured) ?? category.cars[0];
    if (!favourite) continue;
    const card = toCard(favourite);
    if (card) picked.set(card.model.id, card);
    if (picked.size >= limit) break;
  }

  if (picked.size < limit) {
    const rest = fleet
      .flatMap((category) => category.cars)
      .filter((car) => !picked.has(car.model.id))
      .sort(
        (a, b) =>
          Number(a.model.is_featured ? 0 : 1) -
            Number(b.model.is_featured ? 0 : 1) ||
          (a.from ?? Infinity) - (b.from ?? Infinity),
      );
    for (const car of rest) {
      const card = toCard(car);
      if (card) picked.set(card.model.id, card);
      if (picked.size >= limit) break;
    }
  }

  const cars = Array.from(picked.values()).sort(
    (a, b) => a.from - b.from || a.model.display_order - b.model.display_order,
  );
  if (cars.length === 0) return null;
  return { cityId: list.city_id, cityName: list.city_name, cars };
}

/** Live tour packages based in the same city, for the cross-sell band. */
export async function fetchFleetTours(
  cityId: number,
): Promise<FleetTourRow[]> {
  try {
    const res = await fetch(
      `${API_BASE}/public/tours/packages?city_id=${cityId}&page_size=6&sort=recommended`,
      { next: { revalidate: 900 } },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      items?: FleetTourRow[];
    };
    return (data.items ?? [])
      .filter((t) => t.slug && t.package_name)
      .slice(0, 6);
  } catch {
    return [];
  }
}
