// ============================================================
// WAYTERO CUSTOMER — SELF-DRIVE CAR RENTAL
// Doc Ref: Backend/app/modules/admin/public_self_drive_api.py
// The price is per 24-hour day from pick-up; each day includes a km
// allowance, and extra km/hours are billed at the car's own rates.
// ============================================================

import { API_BASE } from "@/lib/apiBase";

export interface SelfDriveCar {
  id: number;
  name: string;
  slug: string;
  brand: string | null;
  model_year: number | null;
  seating_capacity: number | null;
  transmission: "MANUAL" | "AUTOMATIC" | string;
  fuel_type: string | null;
  luggage_capacity: number | null;
  description: string | null;
  per_day_price: number;
  included_km_per_day: number;
  extra_km_rate: number;
  extra_hour_rate: number;
  included_hours_per_day: number;
  security_deposit: number;
  minimum_days: number;
  city_id: number | null;
  city_name: string | null;
  image_url: string | null;
  gallery: string[];
  features: string[];
  seo_title: string | null;
  seo_description: string | null;
  seo_keywords: string | null;
  is_featured: boolean;
  vehicle_count: number;
}

export interface SelfDriveQuote {
  car_id: number;
  car_name: string;
  days: number;
  per_day_price: number;
  included_km_per_day: number;
  included_km_total: number;
  extra_km_rate: number;
  included_hours_per_day: number;
  extra_hour_rate: number;
  rental_amount: number;
  security_deposit: number;
  advance_percent: number;
  advance_amount: number;
  total_payable_at_handover: number;
  km_policy: string;
  terms: string;
}

export interface SelfDriveSettings {
  enabled: boolean;
  min_age: string;
  default_deposit: number;
  advance_percent: number;
  terms: string;
  km_policy: string;
}

export interface CreatedSelfDriveBooking {
  booking_id: number;
  booking_number: string;
  master_booking_number: string;
  status: string;
  days: number;
  per_day_price: number;
  included_km_per_day: number;
  included_km_total: number;
  extra_km_rate: number;
  included_hours_per_day: number;
  extra_hour_rate: number;
  rental_amount: number;
  security_deposit: number;
  advance_amount: number;
  total_payable_at_handover: number;
  pickup_at: string;
  return_due_at: string;
  km_policy: string;
  message: string;
}

const base = API_BASE.replace(/\/$/, "");

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    next: { revalidate: 120 },
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
  return (await res.json()) as T;
}

export async function fetchSelfDriveCars(cityId?: number): Promise<SelfDriveCar[]> {
  try {
    return await getJson<SelfDriveCar[]>(
      `/public/self-drive/cars${cityId ? `?city_id=${cityId}` : ""}`,
    );
  } catch {
    return [];
  }
}

export async function fetchSelfDriveCar(slug: string): Promise<SelfDriveCar | null> {
  try {
    return await getJson<SelfDriveCar>(`/public/self-drive/cars/${slug}`);
  } catch {
    return null;
  }
}

export async function fetchSelfDriveSettings(): Promise<SelfDriveSettings | null> {
  try {
    return await getJson<SelfDriveSettings>("/public/self-drive/settings");
  } catch {
    return null;
  }
}

// ── Client-side calls (auth required only for create) ───────────────────────

export async function quoteSelfDrive(
  carId: number,
  pickupAt: string,
  returnAt: string,
): Promise<SelfDriveQuote> {
  const { default: api } = await import("@/lib/api");
  const res = await api.post<SelfDriveQuote>("/public/self-drive/quote", {
    car_id: carId,
    pickup_at: pickupAt,
    return_at: returnAt,
  });
  return res.data;
}

export async function createSelfDriveBooking(body: {
  car_id: number;
  pickup_at: string;
  return_at: string;
  pickup_branch?: string;
  customer_notes?: string;
}): Promise<CreatedSelfDriveBooking> {
  const { default: api } = await import("@/lib/api");
  const res = await api.post<CreatedSelfDriveBooking>(
    "/public/self-drive/create-booking",
    body,
  );
  return res.data;
}
