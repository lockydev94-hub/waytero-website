// ============================================================
// reviews — published guest feedback from the booking database.
//
// One source for the homepage band and the cab landing pages. The endpoint
// only returns feedback an admin approved, so a caller never has to decide
// whether a review is publishable; an empty result means "show nothing",
// never "show 0 stars".
// ============================================================

import { API_BASE } from "@/lib/apiBase";

export interface GuestReview {
  author: string;
  rating: number;
  text: string;
  date: string;
  city: string | null;
}

export interface ReviewSummary {
  average_rating: number;
  total_reviews: number;
  items: GuestReview[];
}

export async function fetchGuestReviews(
  params: {
    /** Only reviews on bookings made in this city. */
    cityId?: number;
    /** Cab category, matched through the booking's cab service line. */
    categoryId?: number;
    /** One cab model, matched through the booking's vehicle assignment. */
    modelId?: number;
    /** One tour package, matched through the booking's TOUR service line. */
    tourPackageId?: number;
    /** One hotel, matched through the booking's HOTEL service line. */
    hotelId?: number;
    /** Whole site by default; CAB / HOTEL / TOUR narrows it. */
    serviceType?: "CAB" | "HOTEL" | "TOUR" | "OTHER";
    limit?: number;
    revalidate?: number;
  } = {},
): Promise<ReviewSummary | null> {
  const qs = new URLSearchParams();
  if (params.cityId) qs.set("city_id", String(params.cityId));
  if (params.categoryId)
    qs.set("vehicle_category_id", String(params.categoryId));
  if (params.modelId) qs.set("cab_model_id", String(params.modelId));
  if (params.tourPackageId)
    qs.set("tour_package_id", String(params.tourPackageId));
  if (params.hotelId) qs.set("hotel_id", String(params.hotelId));
  if (params.serviceType) qs.set("service_type", params.serviceType);
  qs.set("limit", String(params.limit ?? 5));
  try {
    const res = await fetch(
      `${API_BASE}/public/reviews/summary?${qs.toString()}`,
      { next: { revalidate: params.revalidate ?? 900 } },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as ReviewSummary;
    if (!Array.isArray(data?.items) || !(data.total_reviews > 0)) return null;
    return data;
  } catch {
    return null;
  }
}
