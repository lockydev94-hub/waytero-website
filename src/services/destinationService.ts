// ============================================================
// Destination feed — the public destination pages read this.
// Backend: /public/destinations (app/modules/destination/public_api.py)
// Server-side raw fetch (not the axios client) so SSR/prerender can call it.
// ============================================================

import { API_BASE } from "@/lib/apiBase";

export interface DestinationCard {
  id: number;
  slug: string;
  name: string;
  kind: string;
  district: string | null;
  local_area: string | null;
  city_name: string;
  distance_from_bhubaneswar_km: number | null;
  distance_source: "GOOGLE" | "HAVERSINE" | "MANUAL";
  drive_time_minutes: number | null;
  tagline: string | null;
  summary: string | null;
  cover_image_url: string | null;
  cover_image_alt: string;
  is_featured: boolean;
  tour_count: number;
}

export interface DestinationTour {
  id: number;
  slug: string;
  package_name: string;
  destination: string | null;
  duration_days: number;
  duration_nights: number;
  short_description: string | null;
  city_name: string;
  primary_image_url: string | null;
  starting_price: number | null;
}

export interface DestinationCabVehicle {
  vehicle_category_id: number;
  category_name: string;
  seating_capacity: number | null;
  image_url: string | null;
  icon_url: string | null;
  vehicle_class: string;
  vehicle_label: string;
  vehicle_models: string | null;
  included_hours: number;
  included_km: number;
  package_price: number;
  extra_km_rate: number;
  extra_km_charge: number;
  driver_allowance: number;
  midnight_charge: number;
  total: number;
  rate_source: string;
  actual_distance_km: number;
}

export interface DestinationDetail extends DestinationCard {
  description: string | null;
  geography: {
    city_id: number;
    city_name: string;
    state_id: number | null;
    state_name: string | null;
    district: string | null;
    local_area: string | null;
    latitude: number | null;
    longitude: number | null;
  };
  distance: {
    from_city: string;
    km: number | null;
    source: "GOOGLE" | "HAVERSINE" | "MANUAL";
    drive_time_minutes: number | null;
  };
  best_time: string | null;
  ideal_duration: string | null;
  media: {
    cover_image_url: string | null;
    cover_image_alt: string;
    hero_video_url: string | null;
    gallery: Array<{ image_url: string; alt_text: string; caption: string | null }>;
  };
  highlights: Array<{ title: string; text?: string }>;
  faqs: Array<{ question: string; answer: string }>;
  seo: {
    title: string | null;
    description: string | null;
    keywords: string | null;
    canonical_path: string;
  };
  tours: DestinationTour[];
  cabs: {
    pricing_city_id: number | null;
    pricing_city: string | null;
    route_slug: string | null;
    vehicles: DestinationCabVehicle[];
    self_drive_href: string;
  };
  nearby: Array<{
    slug: string;
    name: string;
    kind: string;
    cover_image_url: string | null;
    cover_image_alt: string;
    distance_from_bhubaneswar_km: number | null;
  }>;
  updated_at: string;
}

/** Published destination cards; [] on any failure (the page then 404s). */
export async function getDestinations(): Promise<DestinationCard[]> {
  try {
    const res = await fetch(`${API_BASE}/public/destinations`, {
      next: { revalidate: 300 },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { items?: DestinationCard[] };
    return Array.isArray(data.items) ? data.items.filter((d) => d?.slug) : [];
  } catch {
    return [];
  }
}

/** Full bundle for one destination; null when unpublished/unknown. */
export async function getDestination(
  slug: string,
): Promise<DestinationDetail | null> {
  try {
    const res = await fetch(
      `${API_BASE}/public/destinations/${encodeURIComponent(slug)}`,
      { next: { revalidate: 300 } },
    );
    if (!res.ok) return null;
    return (await res.json()) as DestinationDetail;
  } catch {
    return null;
  }
}

export const DESTINATION_KIND_LABEL: Record<string, string> = {
  TEMPLE: "Temple town",
  BEACH: "Beach",
  LAKE: "Lake & lagoon",
  WILDLIFE: "Wildlife",
  HILL: "Hill station",
  HERITAGE: "Heritage",
  ISLAND: "Island",
  WATERFALL: "Waterfall",
  ADVENTURE: "Adventure",
  CITY: "City",
};

export function kindLabel(kind: string): string {
  return DESTINATION_KIND_LABEL[kind] ?? "Destination";
}

/** "1 hr 40 min" / "55 min" — avoids printing "0 hr 55 min". */
export function driveTime(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}
