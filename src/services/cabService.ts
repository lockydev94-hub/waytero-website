// ============================================================
// WAYTERO — Public Cab Service (no auth for search/estimate)
// Doc Ref: public_cab_api.py
// ============================================================

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";

export interface PublicCity {
  id: number;
  name: string;
  city_code?: string;
  state_name?: string;
  // City-centre coordinates (migration 0046). Populated by
  // GET /public/cab/cities. Used to bias Google Places autocomplete so
  // "Bhubaneswar Airport" doesn't rank "Bihar, India" above it.
  latitude?: number | null;
  longitude?: number | null;
  // GET /public/cab/cities flags cities with zero configured vehicles;
  // those are filtered before the dropdowns ever see them (nothing is
  // bookable there — owner rule: never advertise an unservable city).
  has_pricing?: boolean;
  vehicle_count?: number;
}

export interface PublicVehicleCategory {
  id: number;
  category_name: string;
  seating_capacity?: number;
  luggage_capacity?: number;
  image_url?: string;
  icon_url?: string;
  display_order: number;
}

export interface CabModelOption {
  id: number;
  name: string;
  slug: string;
  vehicle_class: string;
  vehicle_label: string;
  vehicle_category_id: number;
  category_name: string;
  seating_capacity: number | null;
  luggage_capacity: number | null;
  description: string | null;
  image_url: string | null;
  icon_url: string | null;
  features: string[];
  seo_title: string | null;
  seo_description: string | null;
  seo_keywords: string | null;
  display_order: number;
  is_featured: boolean;
  available_vehicles: number;
}

export interface FareBreakdownItem {
  vehicle_category_id: number;
  category_name: string;
  seating_capacity?: number;
  image_url?: string;
  icon_url?: string;
  base_fare: number;
  minimum_km: number;
  per_km_rate: number;
  driver_allowance: number;
  night_charge_applied: number;
  distance_charge: number;
  is_night: boolean;
  total: number;
  source: string;
  /** Driver-allowance evaluation mode. Migration 0049.
   *  - "PER_TRIP" → flat amount once per trip (legacy default)
   *  - "PER_DAY"  → multiplied by trip_days (multi-day round trips)
   *  - "PER_KM"   → multiplied by billable_km (variable)
   *  - "NONE"     → 0
   */
  driver_allowance_type?: string;
  /** Computed trip-day count for PER_DAY rules (min 1). */
  trip_days?: number;
  /** KM the distance charge was computed against (MAX(actual, minimum) for outstation). */
  billable_km?: number;
  /** Actual trip distance fed into the fare engine. */
  actual_km?: number;
  /** Rate-card class this row prices, when the row came from the card. */
  vehicle_class?: string;
  vehicle_models?: string | null;
  /** The exact car beside the class, when the listing names one. */
  cab_model_id?: number;
  cab_model_name?: string;
  cab_model_slug?: string;
  /** The package behind this row — present only for card-priced options. */
  package?: PackageFareItem;
}

/** One rate-card class, priced as a package for the searched trip.
 *  The site shows these when the city has a rate card, because this is what
 *  the desk quotes and what the booking will be priced at. */
export interface PackageFareItem {
  vehicle_class: string;
  vehicle_label: string;
  vehicle_models?: string | null;
  seating_capacity?: number | null;
  vehicle_category_id: number;
  category_name: string;
  /** Category media uploaded in admin Settings → Vehicle Categories. */
  image_url?: string | null;
  icon_url?: string | null;
  rental_type: string; // LOCAL | OUTSTATION | DAILY
  included_hours: number;
  included_km: number;
  days: number;
  price: number;
  extra_hours: number;
  extra_hour_rate: number;
  extra_hour_charge: number;
  extra_km: number;
  extra_km_rate: number;
  extra_km_charge: number;
  driver_allowance: number;
  midnight_charge: number;
  /** Night-duty surcharge from the card, already inside `total`. */
  night_charge: number;
  is_night: boolean;
  total: number;
  rate_source: "CITY" | "PLATFORM";
  toll_included: boolean;
  parking_included: boolean;
  night_halt_included: boolean;
}

export interface FareEstimateOut {
  distance_km: number;
  trip_type: string;
  pickup_datetime?: string;
  return_datetime?: string;
  categories: FareBreakdownItem[];
  /** Empty when the city has no rate card — then `categories` is the answer. */
  packages?: PackageFareItem[];
}

export interface CabStopIn {
  name: string;
  latitude?: number;
  longitude?: number;
  city_id?: number;
}

/** One place on the route, as the server placed it. `city_name` is what lets the
 *  results page say "this Local ends in Puri" instead of guessing. */
export interface TripCheckPoint {
  name: string;
  city_id: number | null;
  city_name: string | null;
  match: "CITY_ID" | "COORDS" | "NAME" | "NONE";
  latitude: number | null;
  longitude: number | null;
}

/** The server's verdict on whether the chosen trip type matches the places.
 *  `errors` block the booking; the rest is shown as guidance. */
export interface TripCheckOut {
  trip_type: string;
  is_valid: boolean;
  errors: string[];
  warnings: string[];
  hints: string[];
  detected_type: string | null;
  crosses_cities: boolean;
  cities: string[];
  pickup: TripCheckPoint;
  drop: TripCheckPoint | null;
  stops: TripCheckPoint[];
  distance_km: number | null;
  duration: {
    minutes: number | null;
    arrival: string | null;
    source: "AVERAGE_SPEED";
    avg_speed_kmh: number;
  };
}

export interface CreateCabBookingIn {
  city_id: number;
  trip_type: string;
  /** Required for PER_KM; a package booking names `vehicle_class` instead and
   *  the server derives the category from the card. */
  vehicle_category_id?: number;
  /** PACKAGE prices from the rate card — the same figure the results page
   *  showed. The server re-prices from the class, hours and kilometres. */
  pricing_mode?: "PACKAGE" | "PER_KM";
  vehicle_class?: string;
  cab_model_id?: number;
  hours?: number;
  km?: number;
  days?: number;
  pickup_location: string;
  pickup_latitude?: number;
  pickup_longitude?: number;
  drop_location?: string;
  drop_latitude?: number;
  drop_longitude?: number;
  /** Places the car visits between pickup and drop. The server measures the
   *  extra legs, so a detour is priced rather than ignored. */
  stops?: CabStopIn[];
  /** The journey comes back to its pickup (local round trip, Cab Rent driven
   *  home). The server doubles the measured route on this flag. */
  return_to_pickup?: boolean;
  pickup_datetime: string;
  /** Return date for ROUND_TRIP. ISO datetime. */
  return_datetime?: string;
  estimated_distance_km?: number;
  passenger_count?: number;
  special_instructions?: string;
  /** Upfront fare (pre-GST) from /public/cab/fare-estimate. Treated as a
   *  hint — the server recomputes via calculate_fare() and returns the
   *  canonical value (with a warning if they differ). See public_cab_api.py
   *  create_cab_booking for the recompute logic. */
  estimated_amount?: number;
  /** Coupon code the customer applied during the review step. The server
   *  re-validates it against the recomputed amount and, if valid, persists
   *  the discount to cab_bookings + coupon_usages so close-trip + invoice
   *  math picks it up. */
  coupon_code?: string;
  /** Coupon id at preview time. Optional — server re-derives from coupon_code
   *  if not provided. */
  coupon_id?: number;
  /** Discount amount (₹) computed during the coupon preview. Best-effort —
   *  the server's re-validation is authoritative. */
  coupon_discount?: number;
  /** Offer the customer came through (slug from /offers/{slug} CTAs).
   *  Attribution hint only — the server resolves the real offer and books
   *  normally with NULL when it doesn't match. */
  offer_slug?: string;
}

export interface GoogleMapsKeyOut {
  api_key: string | null;
  map_id: string | null;
  is_active: boolean;
}

export interface PublicTripType {
  code: string;       // LOCAL | AIRPORT | OUTSTATION | ONE_WAY | ROUND_TRIP
  display_name: string;
  description: string;
  icon: string;       // backend-supplied hint; frontend maps to Lucide icon
}

// ── Auth payloads (Doc Ref: 01_AUTH_API.md) ────────────────────────────────
export interface OtpSentOut {
  mobile_number: string;
  message: string;
  expires_in_seconds: number;
  /** Only populated in non-production for dev convenience. */
  dev_otp?: string | null;
}

export interface LoginOut {
  user: {
    id: string;
    mobile: string;
    email?: string | null;
    full_name?: string | null;
    user_type: string;
  };
  tokens: {
    access_token: string;
    refresh_token: string;
    token_type: string;
    expires_in: number;
  };
  session_id: string;
}

export interface CouponApplyIn {
  coupon_code: string;
  service_type: "CAB" | "HOTEL" | "TOUR";
  vehicle_category_id?: number;
  city_id?: number;
  hotel_id?: number;
  hotel_room_category_id?: number;
  tour_package_id?: number;
  pickup_datetime?: string;
  return_datetime?: string;
  booking_amount: number;
  // Customer identity and fulfilling partner are resolved by the server.
}

export interface CouponApplyOut {
  valid: boolean;
  discount_amount: number;
  final_amount: number;
  message: string;
  coupon_id: number | null;
  coupon_type: "PLATFORM" | "PARTNER_ONLY" | "PLATFORM_PARTNER";
}

/** Only these funding labels are customer-facing; anything unknown renders
 *  no label rather than a invented one. */
export const COUPON_FUNDING_LABELS: Record<CouponApplyOut["coupon_type"], string> = {
  PLATFORM: "Platform offer",
  PARTNER_ONLY: "Partner offer — redeemed cabs come from the partner that funds this coupon",
  PLATFORM_PARTNER: "Partner offer — funded jointly by the platform and partner",
};

export interface CustomerMeOut {
  id: number;
  uuid: string;
  customer_code: string;
  first_name?: string | null;
  last_name?: string | null;
  mobile_number?: string | null;
  /** Server-computed: mobile_number is a usable number, not the `fb_`
   *  placeholder a Google-only account gets. Single source of truth for the
   *  "must add a mobile before booking" rule. */
  has_real_mobile?: boolean;
  email?: string | null;
  city_id?: number | null;
}

async function get<T>(path: string, params?: Record<string, string | number>): Promise<T> {
  const url = new URL(`${BASE}${path}`);
  if (params) {
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, String(v)));
  }
  const res = await fetch(url.toString(), { cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.message ?? json?.detail ?? `${res.status} ${res.statusText}`);
  return json;
}

export const cabService = {
  getCities: async (): Promise<PublicCity[]> => {
    const rows = await get<PublicCity[]>("/public/cab/cities");
    // Only cities with at least one vehicle configured are selectable —
    // a city with zero vehicles can never show a fare.
    return rows.filter((c) => c.has_pricing !== false);
  },

  /** Nearest active city to a (lat, lng) — used to derive city_id after a
   *  Google Places pick. Returns null if no active city has coords yet. */
  matchNearestCity: (lat: number, lng: number): Promise<PublicCity | null> => {
    const url = new URL(`${BASE}/public/cab/cities/match`);
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lng", String(lng));
    return fetch(url.toString(), { cache: "no-store" })
      .then(async (res) => {
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
        const json = await res.json();
        // Empty body = null match
        return (json && Object.keys(json).length > 0) ? json as PublicCity : null;
      });
  },

  /** Active cab trip types (driven by the backend's default + city rules). */
  getTripTypes: (): Promise<PublicTripType[]> =>
    get("/public/cab/trip-types"),

  getVehicleCategories: (): Promise<PublicVehicleCategory[]> =>
    get("/public/cab/vehicle-categories"),

  /** Master cars for the listing, with live fleet counts for the city. */
  getCabModels: (cityId?: number): Promise<CabModelOption[]> =>
    get("/public/cab/models", cityId ? { city_id: cityId } : {}),

  getFareEstimate: (
    city_id: number,
    distance_km: number,
    trip_type: string,
    pickup_datetime?: string,
    return_datetime?: string,
  ): Promise<FareEstimateOut> =>
    get("/public/cab/fare-estimate", {
      city_id,
      distance_km,
      trip_type,
      ...(pickup_datetime ? { pickup_datetime } : {}),
      ...(return_datetime ? { return_datetime } : {}),
    }),

  /** Does the chosen trip type match these places? The same check the create
   *  path enforces, so the page can refuse a Local booking that ends in another
   *  city before the customer fills in the review step. */
  checkTrip: async (body: {
    trip_type: string;
    pickup: CabStopIn;
    drop?: CabStopIn | null;
    stops?: CabStopIn[];
    pickup_datetime?: string;
    return_datetime?: string;
    return_to_pickup?: boolean;
    distance_km?: number;
  }): Promise<TripCheckOut> => {
    const json = await post<{ data: TripCheckOut }>("/public/cab/trip-check", body);
    return json.data;
  },

  /** Returns the admin-configured Google Maps API key (or null if not set). */
  getGoogleMapsKey: (): Promise<GoogleMapsKeyOut> =>
    get("/public/cab/google-maps-key"),

  /** Auth capabilities — whether mobile-OTP login is available. Requires an
   *  active SMS provider (MSG91) in admin Settings → API Integrations; without
   *  one the web auth modal hides the mobile/OTP UI and Google sign-in saves
   *  mobiles as UNVERIFIED. */
  getAuthConfig: (): Promise<{ sms_configured: boolean; mobile_login_enabled: boolean }> =>
    get<{ data?: { sms_configured: boolean; mobile_login_enabled: boolean } }>("/auth/config").then(
      (json) => json?.data ?? { sms_configured: false, mobile_login_enabled: false },
    ),

  /** Save a mobile WITHOUT OTP verification — stored as UNVERIFIED. Used after
   *  Google sign-in when no SMS provider is integrated; when SMS is active use
   *  sendOtp + attachMobile instead. */
  saveMobile: (mobile: string) =>
    import("@/lib/api").then(({ default: api, toFriendlyError }) =>
      api
        .patch<CustomerMeOut>("/customers/me/mobile", { mobile_number: mobile })
        .then((r) => r.data)
        .catch((e) => {
          throw toFriendlyError(e);
        }),
    ),

  // ── OTP login (backend issues the tokens; dev_otp returned in non-prod) ──
  /** purpose defaults to LOGIN; pass "MOBILE_ATTACH" when the OTP is for
   *  attaching a new mobile to an existing (Google) account so it can't
   *  collide with a login OTP for the same number. */
  sendOtp: (mobile: string, purpose: "LOGIN" | "MOBILE_ATTACH" = "LOGIN"): Promise<OtpSentOut> =>
    post("/auth/send-otp", { mobile, purpose }),

  verifyOtp: (mobile: string, otp: string): Promise<LoginOut> =>
    post("/auth/verify-otp", { mobile, otp }),

  /** Firebase/Google sign-in. The web client gets an ID token from
   *  signInWithPopup(GoogleAuthProvider), then we exchange it with the
   *  backend for our own JWT pair (same envelope as verifyOtp). */
  signInWithFirebase: (id_token: string): Promise<LoginOut> =>
    post("/auth/firebase-sign-in", { id_token }),

  // ── Coupon preview (re-checks eligibility + returns discount) ──
  applyCoupon: async (body: CouponApplyIn): Promise<CouponApplyOut> => {
    const { default: api } = await import("@/lib/api");
    try {
      const res = await api.post<Omit<CouponApplyOut, "discount_amount" | "final_amount"> & {
        discount_amount: number | string;
        final_amount: number | string;
      }>("/public/coupon/validate", body);
      // FastAPI serializes Decimal as strings; normalize before display/math.
      const discount_amount = Number(res.data.discount_amount);
      const final_amount = Number(res.data.final_amount);
      if (!Number.isFinite(discount_amount) || !Number.isFinite(final_amount)) {
        throw new Error("Couldn't read the coupon total. Please try again.");
      }
      return { ...res.data, discount_amount, final_amount };
    } catch (error) {
      const { isAxiosError } = await import("axios");
      if (isAxiosError(error)) {
        const detail = error.response?.data?.detail ?? error.response?.data?.message;
        if (typeof detail === "string") throw new Error(detail);
      }
      throw error;
    }
  },

  // ── Customer profile (auth required — uses apiClient for token attach) ──
  getCustomerMe: () =>
    import("@/lib/api").then(({ default: api }) =>
      api.get<CustomerMeOut>("/customers/me").then((r) => r.data),
    ),

  /** Verify the MOBILE_ATTACH OTP and attach the mobile to the current
   *  account. Unlike /auth/verify-otp this never creates a new customer —
   *  the Google user keeps their identity and gains a real mobile. */
  attachMobile: (mobile: string, otp: string) =>
    import("@/lib/api").then(({ default: api }) =>
      api
        .post<CustomerMeOut>("/customers/me/mobile/verify-otp", { mobile_number: mobile, otp })
        .then((r) => r.data),
    ),

  /** Attach / update the email on the current account (mobile-OTP login flow). */
  updateEmail: (email: string) =>
    import("@/lib/api").then(({ default: api, toFriendlyError }) =>
      api
        .patch<CustomerMeOut>("/customers/me/email", { email })
        .then((r) => r.data)
        .catch((e) => {
          throw toFriendlyError(e);
        }),
    ),

  /** Auth required — token auto-attached by the apiClient interceptor.
   *
   *  The response includes the server-recomputed `estimated_amount`, the
   *  persisted coupon snapshot, and a `warning` string when the FE hint
   *  differed from the server total (or no pricing rule was found). The FE
   *  should surface that warning to the customer so they know why the
   *  total might differ from the quote step. */
  createBooking: async (body: CreateCabBookingIn) => {
    const { default: api, toFriendlyError } = await import("@/lib/api");
    try {
      const res = await api.post<{
        success: boolean;
        data: {
          master_booking_number: string;
          cab_booking_number: string;
          status: string;
          estimated_amount: number;
          coupon_code: string | null;
          coupon_discount: number;
          warning: string | null;
        };
      }>("/public/cab/create-booking", body);
      return res.data.data;
    } catch (e) {
      throw toFriendlyError(e);
    }
  },
};

export default cabService;
