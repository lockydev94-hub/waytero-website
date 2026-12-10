"use client";

/**
 * /cabs/results — shows every active vehicle category with an upfront fare
 * breakdown for the searched route. "Book Now" opens the BookingAuthGate;
 * once authenticated the user confirms and POST /public/cab/create-booking
 * files the master + cab booking, then redirects to /bookings.
 *
 * Sidebar: booking-type chip switcher (LOCAL / OUTSTATION / AIRPORT /
 * ROUND_TRIP) — re-fetches the fare estimate under the new
 * trip_type — cab category checkboxes, distance override, and advance
 * filter (sort, min seats, price range).
 *
 * Fare breakdown rows show exactly what the backend returned:
 *   total = base_fare
 *         + max(0, distance - minimum_km) * per_km_rate
 *         + driver_allowance
 *         + (night_charge if is_night else 0)
 * `minimum_km` is km *included* in base fare, NOT a minimum-charge
 * threshold (Doc Ref: migration 0022_pricing_formula_fix). The total is
 * pre-tax; GST is added at trip close.
 *
 * Doc Ref: BRD Part 3 §35 (fare engine), API Doc §7 (create cab booking)
 */

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import {
  Car, Users, Luggage, MapPin, Navigation, Calendar, Clock,
  Info, ChevronRight, ChevronDown, Loader2, ShieldCheck, CheckCircle2,
  SearchX, ListFilter, RotateCcw, X, ArrowRight, Plus, Trash2, AlertTriangle,
  Moon, Zap, Headphones, ReceiptText,
} from "lucide-react";
import { Container, MotionStagger, MotionStaggerItem, MotionGlow } from "@/components/ui";
import BookingAuthGate from "@/components/booking/BookingAuthGate";
import BookingReviewModal from "@/components/booking/BookingReviewModal";
import ProfileCompletionModal from "@/components/auth/ProfileCompletionModal";
import { cabService, type CabModelOption, type CabStopIn, type FareBreakdownItem, type FareEstimateOut, type PackageFareItem, type PublicCity, type TripCheckOut } from "@/services/cabService";
import OutOfServiceAreaNotice from "@/components/forms/OutOfServiceAreaNotice";
import PlaceAutocompleteInput from "@/components/forms/PlaceAutocompleteInput";
import { useTaxConfig } from "@/lib/useTaxConfig";
import { usePaymentConfig } from "@/lib/usePaymentConfig";
import { cabUpfrontTaxNote } from "@/lib/taxConfig";
import { outOfServiceArea } from "@/lib/serviceArea";
import { citySlug, findCityBySlug } from "@/lib/citySlug";
import { categorySlug } from "@/lib/cabFleet";
import { useAuth } from "@/hooks/useAuth";

function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h <= 0) return `${m}m`;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

/** Night window used by the fare engine's night charge (22:00 – 06:00 IST).
 *  The picker is already IST wall-clock, so the time string is enough. */
function isNightClock(time: string): boolean {
  const [h] = time.split(":").map(Number);
  return Number.isFinite(h) && (h >= 22 || h < 6);
}

function formatArrival(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const TRIP_LABELS: Record<string, string> = {
  LOCAL: "Local",
  OUTSTATION: "Outstation",
  AIRPORT: "Airport Transfer",
  ROUND_TRIP: "Round Trip",
  DAILY: "Cab Rent (With Driver)",
};

const INR = (n: number | string) =>
  `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

/** Set a query value, or remove the key when the customer cleared it. */
function setQueryValue(sp: URLSearchParams, key: string, value: string) {
  if (value) sp.set(key, value);
  else sp.delete(key);
}

/**
 * A rate-card class presented in the same shape as a per-km fare row, so the
 * existing filters, sorting and review step work unchanged.
 *
 * The card's own package is attached as `package`: the card renders its
 * breakdown from that, and the booking sends the class back to the server so
 * the fare the customer saw is the fare the server computes.
 */
function packageToOption(p: PackageFareItem, distanceKm: number): FareBreakdownItem {
  return {
    vehicle_category_id: p.vehicle_category_id,
    category_name: p.vehicle_label,
    seating_capacity: p.seating_capacity ?? undefined,
    image_url: p.image_url ?? undefined,
    icon_url: p.icon_url ?? undefined,
    base_fare: Number(p.price),
    minimum_km: p.included_km,
    per_km_rate: Number(p.extra_km_rate),
    driver_allowance: Number(p.driver_allowance),
    night_charge_applied: Number(p.midnight_charge) + Number(p.night_charge ?? 0),
    distance_charge: Number(p.extra_km_charge),
    is_night: !!p.is_night,
    total: Number(p.total),
    source: p.rate_source === "CITY" ? "city_specific" : "default",
    actual_km: distanceKm,
    billable_km: p.included_km + Number(p.extra_km),
    trip_days: p.days,
    vehicle_class: p.vehicle_class,
    vehicle_models: p.vehicle_models,
    package: p,
  };
}

/** Unique per option: several classes share one category. */
const optionKey = (c: FareBreakdownItem) =>
  c.cab_model_id
    ? `model-${c.cab_model_id}`
    : c.vehicle_class ?? String(c.vehicle_category_id);

// ── Filter helper (pure, client-side) ─────────────────────────────────────
type SortMode = "recommended" | "price_asc" | "price_desc";

/** A staged edit from the mismatch modal. Nothing here hits the fare until
 *  the customer saves; `newStop` is the input box, not part of the route. */
interface RouteDraft {
  pickup: string;
  drop: string;
  date: string;
  time: string;
  returnDate: string;
  returnTime: string;
  stops: CabStopIn[];
  newStop: string;
}

interface FilterState {
  selected: Set<number>;       // empty set = "all visible"
  minSeats: number;
  priceMin: number | "";       // "" = open-ended
  priceMax: number | "";
  sort: SortMode;
}

function applyFilters(
  cats: FareBreakdownItem[],
  f: FilterState,
): FareBreakdownItem[] {
  const out = cats.filter(c => {
    // Category visibility: empty set means "all visible"; otherwise
    // a category must be explicitly selected to show.
    if (f.selected.size > 0 && !f.selected.has(c.vehicle_category_id)) return false;
    const seats = c.seating_capacity ?? 1;
    if (seats < f.minSeats) return false;
    const total = Number(c.total);
    if (f.priceMin !== "" && total < Number(f.priceMin)) return false;
    if (f.priceMax !== "" && total > Number(f.priceMax)) return false;
    return true;
  });
  if (f.sort === "price_asc")  return [...out].sort((a, b) => Number(a.total) - Number(b.total));
  if (f.sort === "price_desc") return [...out].sort((a, b) => Number(b.total) - Number(a.total));
  // "recommended" = backend order (vehicle_categories.display_order, then id)
  return out;
}

// Booking-type tab codes. Kept in sync with the search form (HeroSearchForm / CabSearchForm).
const BOOKING_TYPES = ["LOCAL", "OUTSTATION", "AIRPORT", "ROUND_TRIP", "DAILY"] as const;
type BookingType = (typeof BOOKING_TYPES)[number];

function ResultsContent() {
  const router = useRouter();
  const rawParams = useSearchParams();
  const params = useMemo(() => rawParams ?? new URLSearchParams(), [rawParams]);

  // Route values are editable from the trip-warning modal, so they live in
  // state. The URL is still kept in sync for shareable links.
  const [pickup, setPickup] = useState(params.get("pickup") ?? "");
  const [drop, setDrop] = useState(params.get("drop") ?? "");
  const [plat, setPlat] = useState<string | null>(params.get("plat"));
  const [plng, setPlng] = useState<string | null>(params.get("plng"));
  const [dlat, setDlat] = useState<string | null>(params.get("dlat"));
  const [dlng, setDlng] = useState<string | null>(params.get("dlng"));
  const cityParam = params.get("city_id");
  const citySlugParam = params.get("city");
  const [date, setDate] = useState(params.get("date") ?? "");
  const [time, setTime] = useState(params.get("time") ?? "");
  const [returnDate, setReturnDate] = useState(params.get("return_date") ?? "");
  const [returnTime, setReturnTime] = useState(params.get("return_time") ?? "");
  // Passengers and driver notes are part of the booking, so they are editable
  // too (the review step can change them before the booking exists).
  const [pax, setPax] = useState(Number(params.get("pax") ?? "1"));
  // An airport transfer is stored as an ordinary pickup→drop pair, so the
  // direction the customer chose rides along in the driver note — otherwise
  // the desk sees "address → airport" with no sign it was a drop-off.
  const [notes, setNotes] = useState(() => {
    switch (params.get("transfer")) {
      case "PICK_UP":  return "Airport transfer: pick up from the airport";
      case "DROP_OFF": return "Airport transfer: drop off at the airport";
      default:         return "";
    }
  });
  const distanceParam = params.get("distance_km");
  // A fare row clicked on a landing page names the cab class it priced;
  // keep the results page on that class instead of showing the whole card.
  const categoryParam = params.get("category_id");
  // A car's own landing page sends the exact model it was advertising, so
  // "Book this cab" opens on that car rather than the whole class.
  const modelParam = params.get("model_id");
  // Offer ride-through (carried from /offers/{slug} CTAs): slug is the
  // attribution hint sent to create-booking; coupon auto-applies in the
  // review modal; name is display-only.
  // Set by the search form's One way / Round trip choice for Local and Cab
  // Rent: the route is driven twice, so the server doubles the kilometres.
  const returnToPickup = params.get("return_to_pickup") === "1";
  const offerSlug = params.get("offer") ?? "";
  const offerCoupon = params.get("coupon") ?? "";
  const offerName = params.get("offer_name") ?? "";

  // Trip type lives in state, mirrored to the URL so deep-links still work
  // and the back button stays sane. One-shot mount-effect keeps them in sync.
  // Default to LOCAL — the most common cab booking type in India. The search
  // forms always include trip_type in the URL, so this only affects bare
  // deep-links.
  const [tripType, setTripType] = useState<string>(
    (params.get("trip_type") ?? "LOCAL").toUpperCase(),
  );
  // A Cab Rent has no destination — it is sold by the day. The URL may still
  // carry one from a different search, so the drop is dropped rather than
  // labelled "not allowed" everywhere below.
  const routeDrop = tripType === "DAILY" ? "" : drop;

  const [cities, setCities] = useState<PublicCity[]>([]);
  const [cityId, setCityId] = useState<number | null>(cityParam ? Number(cityParam) : null);
  // `?city=bhubaneswar` needs the city feed before it can become the id the
  // fare API takes; hold the estimate until that one lookup resolves.
  const [cityResolved, setCityResolved] = useState(!citySlugParam || !!cityParam);
  // Distance starts from URL; the trip-type fallback kicks in below in an
  // effect when it's missing — needed because LOCAL / ROUND_TRIP
  // searches don't have a drop location to derive distance from.
  const [distanceKm, setDistanceKm] = useState<number | null>(
    distanceParam ? Number(distanceParam) : null,
  );
  const [manualDistance, setManualDistance] = useState("");
  const [estimate, setEstimate] = useState<FareEstimateOut | null>(null);
  const [cabModels, setCabModels] = useState<CabModelOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Pickup coords outside every serviced city → "not served yet" notice.
  const [outOfAreaPick, setOutOfAreaPick] = useState<string | null>(null);

  // ── Stops and the trip-type guard ────────────────────────────────────────
  // A stop is a real leg of the journey: the server measures it, prices it, and
  // uses it to decide whether the chosen booking type is even plausible.
  // Stops can arrive from the search form (Multi Way sends them in order) as
  // well as being edited here. They are part of the quote and the booking, so
  // a deep link that carries them must price them too.
  const [stops, setStops] = useState<CabStopIn[]>(() => {
    const raw = params.get("stops");
    if (!raw) return [];
    return raw
      .split("|")
      .map(s => s.trim())
      .filter(Boolean)
      .map(name => ({ name }));
  });
  const [newStop, setNewStop] = useState("");
  const [tripCheck, setTripCheck] = useState<TripCheckOut | null>(null);
  const [tripCheckLoading, setTripCheckLoading] = useState(false);
  // A mismatch opens a modal once per server verdict, not on every render.
  // Closing it leaves the booking blocked; the Book button reopens it.
  const [tripWarningOpen, setTripWarningOpen] = useState(false);
  const [tripWarningEditing, setTripWarningEditing] = useState(false);
  const [routeDraft, setRouteDraft] = useState<RouteDraft | null>(null);
  const [routeDraftError, setRouteDraftError] = useState<string | null>(null);
  const tripWarningShown = useRef<string | null>(null);
  // A saved route edit makes the customer's original search distance stale;
  // the server's measured route must be allowed to replace it.
  const routeEditedRef = useRef(false);

  // What the server says the trip is: blocks booking when the type and the
  // places disagree (a Local ending in another city). Ignore a verdict that
  // belongs to the previous trip type while the new check is still in flight.
  const tripCheckMatches = tripCheck?.trip_type === tripType;
  const tripBlocked = tripCheckMatches && (tripCheck?.errors.length ?? 0) > 0;
  const tripErrors = tripCheckMatches ? (tripCheck?.errors ?? []) : [];
  const tripHints = tripCheckMatches
    ? [...(tripCheck?.warnings ?? []), ...(tripCheck?.hints ?? [])]
    : [];

  const tripErrorSignature = tripErrors.length
    ? `${tripType}|${tripCheck?.detected_type ?? ""}|${tripErrors.join("|")}`
    : "";

  // Show the mismatch as a modal as soon as the server reports one. The
  // signature keeps a dismissed modal closed until the verdict actually changes.
  useEffect(() => {
    if (!tripErrorSignature) {
      tripWarningShown.current = null;
      setTripWarningOpen(false);
      setTripWarningEditing(false);
      setRouteDraft(null);
      setRouteDraftError(null);
      return;
    }
    if (tripWarningShown.current === tripErrorSignature) return;
    tripWarningShown.current = tripErrorSignature;
    setTripWarningOpen(true);
  }, [tripErrorSignature]);

  // Booking flow state
  const [selected, setSelected] = useState<FareBreakdownItem | null>(null);
  // A schedule edit re-quotes the fare; the same cab class stays selected
  // across that new estimate instead of dropping the customer back to zero.
  const keepSelection = useRef<string | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<{ master_booking_number: string; cab_booking_number: string } | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const auth = useAuth();

  // ── Sidebar filter state ─────────────────────────────────────────────────
  const [selectedCategories, setSelectedCategories] = useState<Set<number>>(new Set());
  // Applied once, after the estimate says which classes this city can price.
  const categoryPreselectDone = useRef(false);
  const [sortMode, setSortMode] = useState<SortMode>("recommended");
  const [minSeats, setMinSeats] = useState<number>(1);
  const [priceMin, setPriceMin] = useState<number | "">("");
  const [priceMax, setPriceMax] = useState<number | "">("");
  const [showAdvance, setShowAdvance] = useState<boolean>(false);
  // Phones get the filter card collapsed so the first cab is above the fold;
  // the panel is always open from `lg` up.
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  // The sidebar's route card is seeded from the URL (deep links carry the
  // pickup/drop a landing or route page was priced for) and re-synced whenever
  // the trip-warning editor saves a new route.
  const [routePickupInput, setRoutePickupInput] = useState(pickup);
  const [routeDropInput, setRouteDropInput] = useState(drop);
  useEffect(() => setRoutePickupInput(pickup), [pickup]);
  useEffect(() => setRouteDropInput(drop), [drop]);

  // Load cities for fallback city picker and to resolve the readable slug.
  useEffect(() => {
    cabService.getCities().then(setCities).catch(() => {});
  }, []);

  // Route editors recommend places inside the trip's city: Maps predictions
  // are biased to its centre, and the served-city list backs that up when
  // Maps is unavailable.
  const activeCity = useMemo(
    () => cities.find((c) => c.id === cityId) ?? null,
    [cities, cityId],
  );
  const placeBias = useMemo(
    () =>
      activeCity && activeCity.latitude != null && activeCity.longitude != null
        ? { lat: activeCity.latitude, lng: activeCity.longitude }
        : null,
    [activeCity],
  );
  const placeFallbacks = useMemo(
    () =>
      cities.map((c) =>
        c.state_name ? `${c.name}, ${c.state_name}` : c.name,
      ),
    [cities],
  );

  // Listed cars, re-read when the city changes so the fleet counts follow.
  useEffect(() => {
    let cancelled = false;
    cabService
      .getCabModels(cityId || undefined)
      .then((rows) => { if (!cancelled) setCabModels(rows); })
      .catch(() => { if (!cancelled) setCabModels([]); });
    return () => { cancelled = true; };
  }, [cityId]);

  useEffect(() => {
    if (!citySlugParam || cities.length === 0) return;
    const match = findCityBySlug(cities, citySlugParam);
    if (match) {
      setCityId(match.id);
      setOutOfAreaPick(null);
    }
    setCityResolved(true);
  }, [cities, citySlugParam]);

  // Resolve distance when:
  //   (a) both ends have coords → haversine * 1.25
  //   (b) neither coord nor distance is in the URL → fall back to a
  //       trip-type-aware default so the fetch never hangs.
  // Trip types without a drop (LOCAL / ROUND_TRIP without drop)
  // can't derive distance from coords, so the default is what unblocks
  // the fare-estimate call.
  useEffect(() => {
    if (distanceKm != null) return;
    if (plat && plng && dlat && dlng) {
      const straight = haversineKm(Number(plat), Number(plng), Number(dlat), Number(dlng));
      setDistanceKm(Math.round(straight * 1.25 * 10) / 10);
      return;
    }
    // Trip-type defaults — keep in sync with the search forms.
    let defaultKm = 30;
    if (tripType === "LOCAL") defaultKm = 10;
    else if (tripType === "ROUND_TRIP") defaultKm = 50;
    // Cab Rent: one day's package allowance (100 km). The searched schedule
    // decides how many days the server prices.
    else if (tripType === "DAILY") defaultKm = 100;
    else if (tripType === "OUTSTATION" || tripType === "ONE_WAY" || tripType === "AIRPORT") defaultKm = 30;
    setDistanceKm(defaultKm);
  }, [distanceKm, plat, plng, dlat, dlng, tripType]);

  // If we arrived without a city_id (e.g. user picked via Google Places on
  // the hero and the form's nearest-city call hadn't resolved yet), derive
  // it from pickup coords so the fare-estimate call doesn't 400. A pick
  // outside service range of the matched city gets the honest "not served
  // yet" notice instead of another city's fares.
  useEffect(() => {
    if (!cityResolved || cityId != null) return;
    if (!plat || !plng) return;
    cabService.matchNearestCity(Number(plat), Number(plng))
      .then((c) => {
        if (outOfServiceArea(c, Number(plat), Number(plng))) {
          setOutOfAreaPick(pickup ? pickup.split(",")[0] : "this area");
          setLoading(false);
          return;
        }
        if (c) { setOutOfAreaPick(null); setCityId(c.id); }
      })
      .catch(() => {});
  }, [cityId, cityResolved, plat, plng]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── URL ↔ tripType sync (one-shot on mount) ──────────────────────────────
  // If a back-button / deep-link changes the URL's trip_type after we've
  // already mounted, pull it into state. Guarded with a ref so we don't loop.
  const urlSynced = useRef(false);
  useEffect(() => {
    if (urlSynced.current) return;
    urlSynced.current = true;
    const fromUrl = params.get("trip_type")?.toUpperCase();
    if (fromUrl && fromUrl !== tripType) setTripType(fromUrl);
    // We intentionally do not depend on params/tripType — single sync only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A ?category_id from a landing card only becomes a filter when that class
  // is actually priced here. A fleet category with no card row (Hatchback on
  // a city that doesn't sell it) must not filter the page to zero results.
  useEffect(() => {
    if (!estimate || !categoryParam || categoryPreselectDone.current) return;
    categoryPreselectDone.current = true;
    const id = Number(categoryParam);
    // Both products can hold the clicked class: a card package or a per-km
    // category the card does not cover (Hatchback / Luxury).
    const ids = new Set([
      ...(estimate.packages ?? []).map((p) => p.vehicle_category_id),
      ...estimate.categories.map((c) => c.vehicle_category_id),
    ]);
    if (Number.isInteger(id) && id > 0 && ids.has(id)) {
      setSelectedCategories(new Set([id]));
    }
  }, [estimate, categoryParam]);

  // ── Seed: as a new estimate returns, add any new category ids to the
  //    visible set. Existing selections are preserved so the user's intent
  //    carries across trip-type switches. An empty set means "all visible".
  useEffect(() => {
    if (!estimate) return;
    // Deep-linked to one class (clicked fare row): leave the customer's
    // single-class view alone rather than merging the rest of the card in.
    if (categoryParam) return;
    const source = (estimate.packages?.length ?? 0) > 0
      ? estimate.packages!.map(p => p.vehicle_category_id)
      : estimate.categories.map(c => c.vehicle_category_id);
    const ids = new Set(source);
    setSelectedCategories(prev => {
      if (prev.size === 0) return prev; // still "all visible" — keep that
      const merged = new Set(prev);
      let changed = false;
      ids.forEach(id => { if (!merged.has(id)) { merged.add(id); changed = true; } });
      return changed ? merged : prev;
    });
  }, [estimate]);

  // Fetch the fare estimate whenever we have city + distance.
  useEffect(() => {
    if (!cityResolved || cityId == null || distanceKm == null) return;
    setLoading(true);
    setError(null);
    // IST (+05:30) keeps the wall-clock time the customer picked while making
    // the instant unambiguous — partner-funded coupons re-check cab
    // availability over this exact window server-side.
    const pickupDatetime = date && time ? `${date}T${time}:00+05:30` : undefined;
    const returnDatetime =
      returnDate && returnTime ? `${returnDate}T${returnTime}:00+05:30` : undefined;
    cabService
      .getFareEstimate(cityId, distanceKm, tripType, pickupDatetime, returnDatetime)
      .then((res) => {
        setEstimate(res);
        // A Cab Rent has no per-km category rows — the rate card's packages are
        // its whole answer, so only both-empty is "nothing configured".
        if (res.categories.length === 0 && (res.packages?.length ?? 0) === 0) {
          setError("No fare configured for this route yet. Contact support.");
        }
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load fares"))
      .finally(() => setLoading(false));
  }, [cityId, cityResolved, distanceKm, tripType, date, time, returnDate, returnTime]);

  // ── Trip-type guard (debounced) ─────────────────────────────────────────
  // Sent on every meaningful change of the trip, so the page can say "this is
  // not a local ride" while the customer is still on the search results rather
  // than at the payment step. Debounced because a typed stop fires per key.
  useEffect(() => {
    if (!pickup) return;
    let cancelled = false;
    // Drop the previous verdict immediately: otherwise switching trip type
    // briefly shows the old type's warning, and a dismissed modal can reappear
    // with stale text while the debounced check is still pending.
    setTripCheck(null);
    const handle = window.setTimeout(() => {
      if (cancelled) return;
      setTripCheckLoading(true);
      cabService
        .checkTrip({
          trip_type: tripType,
          pickup: {
            name: pickup,
            latitude: plat ? Number(plat) : undefined,
            longitude: plng ? Number(plng) : undefined,
            city_id: cityId ?? undefined,
          },
          drop: routeDrop
            ? {
                name: routeDrop,
                latitude: dlat ? Number(dlat) : undefined,
                longitude: dlng ? Number(dlng) : undefined,
              }
            : null,
          stops,
          return_to_pickup: returnToPickup,
          pickup_datetime: date && time ? `${date}T${time}:00+05:30` : undefined,
          return_datetime:
            returnDate && returnTime ? `${returnDate}T${returnTime}:00+05:30` : undefined,
        })
        .then((res) => {
          if (!cancelled) setTripCheck(res);
        })
        .catch(() => {
          if (!cancelled) setTripCheck(null);
        })
        .finally(() => {
          if (!cancelled) setTripCheckLoading(false);
        });
    }, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
    // `distanceKm` is deliberately absent: the server's measured distance can
    // update it, and re-checking on that write would loop.
  }, [pickup, routeDrop, plat, plng, dlat, dlng, stops, tripType, date, time, returnDate, returnTime, cityId, returnToPickup]);

  // A trip with stops is longer than the direct line. When the server could
  // measure the whole chain, its figure replaces the straight-line default; a
  // distance typed by the customer always wins.
  useEffect(() => {
    const km = tripCheck?.distance_km;
    if (km == null || manualDistance) return;
    // The search form's own figure is kept for a two-point trip — it is the
    // distance the customer was shown when they clicked search. Once there are
    // stops it is the wrong number by definition, so the measured chain wins.
    if (distanceParam && stops.length === 0 && !routeEditedRef.current) return;
    if (distanceKm != null && Math.abs(km - distanceKm) < 0.05) return;
    setDistanceKm(km);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripCheck]);

  // Keep pricing in the pickup's actual city when the route is edited. The
  // server resolves the place name/coords; honour that over a stale city tab.
  useEffect(() => {
    const nextCityId = tripCheck?.pickup?.city_id;
    if (nextCityId && nextCityId !== cityId) setCityId(nextCityId);
  }, [tripCheck, cityId]);

  const effectiveDistance = manualDistance ? Number(manualDistance) : distanceKm;
  const effectiveCityId = cityId;

  // ── Sidebar: filtered + sorted category list ────────────────────────────
  const filterState: FilterState = {
    selected: selectedCategories,
    minSeats,
    priceMin,
    priceMax,
    sort: sortMode,
  };
  // What the customer is offered: the rate card's classes when the city has a
  // card, otherwise the per-km categories. One list, so filters, sorting, the
  // review modal and the booking payload all speak the same shape.
  const options = useMemo<FareBreakdownItem[]>(() => {
    if (!estimate) return [];
    const packages = estimate.packages ?? [];

    /** One priced row per listed car. The class quote is shared by every car
     *  in it, so the price the customer sees is still the check-out price. */
    const expand = (base: FareBreakdownItem): FareBreakdownItem[] => {
      const matches = cabModels.filter((m) =>
        base.vehicle_class
          ? m.vehicle_class === base.vehicle_class
          : m.vehicle_category_id === base.vehicle_category_id,
      );
      if (matches.length === 0) return [base];
      return matches.map((m) => ({
        ...base,
        category_name: base.category_name,
        image_url: m.image_url ?? base.image_url,
        icon_url: m.icon_url ?? base.icon_url,
        seating_capacity: m.seating_capacity ?? base.seating_capacity,
        cab_model_id: m.id,
        cab_model_name: m.name,
        cab_model_slug: m.slug,
      }));
    };

    const list =
      packages.length === 0
        ? estimate.categories.flatMap(expand)
        : (() => {
            const cards = packages.map((p) =>
              packageToOption(p, estimate.distance_km),
            );
            // A city card does not have to cover every fleet category: HATCHBACK
            // and LUXURY, for example, exist and have platform per-km rules but
            // no card row. Dropping them hid sellable cabs from the page (and
            // left their fleet card unclickable), so the priced-per-km
            // categories the card misses are appended — clearly per-km, and
            // booked on the per-km engine.
            const covered = new Set(
              packages.map((p) => p.vehicle_category_id),
            );
            const perKmOnly = estimate.categories.filter(
              (c) => !covered.has(c.vehicle_category_id),
            );
            return [...cards.flatMap(expand), ...perKmOnly.flatMap(expand)];
          })();
    // Deep-linked from a car page: show that car alone. If the model is not
    // priced here (a class the city does not sell), the full list stays so the
    // customer is not dropped on an empty page.
    const vehicleId = modelParam ? Number(modelParam) : null;
    if (vehicleId) {
      const only = list.filter((option) => option.cab_model_id === vehicleId);
      if (only.length) return only;
    }
    return list;
  }, [estimate, cabModels, modelParam]);

  const usingPackages = (estimate?.packages?.length ?? 0) > 0;

  // Re-attach the chosen cab after a schedule change re-priced the trip. The
  // total on the card may legitimately move (a night pickup adds the midnight
  // charge), so the review step re-renders with the server's new figure.
  useEffect(() => {
    const key = keepSelection.current;
    if (!key || !estimate) return;
    const next = options.find((o) => optionKey(o) === key) ?? null;
    keepSelection.current = null;
    if (next) setSelected(next);
    else {
      setSelected(null);
      setReviewOpen(false);
      toast.error("That cab is no longer available at the new time. Pick another one.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, estimate]);

  // The sidebar filter is per bookable category, and several rate classes can
  // share one (six Traveller/Urbania classes are all TEMPO_TRAVELLER). One row
  // per category, showing its cheapest class, keeps the filter honest.
  const filterFacets = useMemo(() => {
    const cheapest = new Map<number, FareBreakdownItem>();
    for (const option of options) {
      const current = cheapest.get(option.vehicle_category_id);
      if (!current || Number(option.total) < Number(current.total)) {
        cheapest.set(option.vehicle_category_id, option);
      }
    }
    return Array.from(cheapest.values());
  }, [options]);

  const filteredCategories = useMemo(
    () => applyFilters(options, filterState),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [options, selectedCategories, minSeats, priceMin, priceMax, sortMode],
  );

  // Max seats across the current estimate, used to bound the seats slider.
  const maxSeats = useMemo(() => {
    if (options.length === 0) return 7;
    return Math.max(1, ...options.map(c => c.seating_capacity ?? 1));
  }, [options]);

  // ── Trip-type switcher (booking type tab) ───────────────────────────────
  const changeTripType = useCallback((code: string) => {
    if (code === tripType) return;
    setTripType(code);
    // Close the mismatch modal and discard the verdict from the old type.
    setTripWarningOpen(false);
    setTripWarningEditing(false);
    setRouteDraft(null);
    setRouteDraftError(null);
    tripWarningShown.current = null;
    setTripCheck(null);
    setTripCheckLoading(false);
    // Close any open booking modal so the user doesn't confirm a card
    // that's about to disappear from the list.
    setAuthOpen(false);
    setReviewOpen(false);
    setSelected(null);
    setCreated(null);
    // Reflect in URL so deep-links + share still work, but use `replace`
    // so the back button returns to /cabs, not a chain of trip-type tabs.
    const sp = new URLSearchParams(params.toString());
    sp.set("trip_type", code);
    // Keep the shared URL readable: swap any legacy numeric city for its slug.
    const cityName = cities.find((c) => c.id === cityId)?.name;
    if (cityName) {
      sp.delete("city_id");
      sp.set("city", citySlug(cityName));
    }
    router.replace(`/cabs/results?${sp.toString()}`, { scroll: false });
  }, [tripType, params, router, cities, cityId]);

  // ── Trip-warning route editor ───────────────────────────────────────────
  const closeTripWarning = () => {
    setTripWarningOpen(false);
    setTripWarningEditing(false);
    setRouteDraft(null);
    setRouteDraftError(null);
  };

  const startRouteEdit = () => {
    setRouteDraft({
      pickup,
      drop: tripType === "DAILY" ? "" : drop,
      date,
      time,
      returnDate,
      returnTime,
      stops: stops.map((s) => ({ ...s })),
      newStop: "",
    });
    setRouteDraftError(null);
    setTripWarningEditing(true);
  };

  const updateRouteDraft = (patch: Partial<RouteDraft>) => {
    setRouteDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const cancelRouteEdit = () => {
    setTripWarningEditing(false);
    setRouteDraft(null);
    setRouteDraftError(null);
  };

  const addDraftStop = () => {
    setRouteDraft((prev) => {
      if (!prev) return prev;
      const name = prev.newStop.trim();
      if (!name) return prev;
      return { ...prev, stops: [...prev.stops, { name }], newStop: "" };
    });
  };

  const saveRouteEdit = () => {
    if (!routeDraft) return;
    const nextPickup = routeDraft.pickup.trim();
    const nextDrop = tripType === "DAILY" ? "" : routeDraft.drop.trim();
    if (!nextPickup) {
      setRouteDraftError("Add a pickup location.");
      return;
    }
    if (tripType !== "DAILY" && !nextDrop) {
      setRouteDraftError("Add a drop location for this booking type.");
      return;
    }
    if (
      (tripType === "ROUND_TRIP" || tripType === "DAILY") &&
      (!routeDraft.date || !routeDraft.time)
    ) {
      setRouteDraftError("Add the pickup date and time for this booking type.");
      return;
    }
    if (
      (tripType === "ROUND_TRIP" || tripType === "DAILY") &&
      (!routeDraft.returnDate || !routeDraft.returnTime)
    ) {
      setRouteDraftError(
        tripType === "ROUND_TRIP"
          ? "A round trip needs a return date and time."
          : "A Cab Rent needs the date and time it ends.",
      );
      return;
    }
    if (
      routeDraft.date &&
      routeDraft.time &&
      routeDraft.returnDate &&
      routeDraft.returnTime
    ) {
      const start = new Date(`${routeDraft.date}T${routeDraft.time}`);
      const end = new Date(`${routeDraft.returnDate}T${routeDraft.returnTime}`);
      if (
        Number.isFinite(start.getTime()) &&
        Number.isFinite(end.getTime()) &&
        end <= start
      ) {
        setRouteDraftError("The return must be after the pickup.");
        return;
      }
    }

    const endsChanged = nextPickup !== pickup || nextDrop !== routeDrop;
    const stopsChanged =
      routeDraft.stops.length !== stops.length ||
      routeDraft.stops.some((s, i) => s.name !== stops[i]?.name);
    const routeChanged = endsChanged || stopsChanged;
    const sp = new URLSearchParams(params.toString());
    setQueryValue(sp, "pickup", nextPickup);
    setQueryValue(sp, "drop", nextDrop);
    setQueryValue(sp, "date", routeDraft.date);
    setQueryValue(sp, "time", routeDraft.time);
    setQueryValue(sp, "return_date", routeDraft.returnDate);
    setQueryValue(sp, "return_time", routeDraft.returnTime);
    if (endsChanged) {
      // The old place coordinates describe a different pickup/drop. Drop them
      // so the server resolves the new names instead of trusting stale points.
      sp.delete("plat");
      sp.delete("plng");
      sp.delete("dlat");
      sp.delete("dlng");
    }
    if (routeChanged) {
      // The searched distance belongs to the old route; let the server's
      // measured chain replace it.
      sp.delete("distance_km");
    }
    router.replace(`/cabs/results?${sp.toString()}`, { scroll: false });

    setPickup(nextPickup);
    setDrop(nextDrop);
    setDate(routeDraft.date);
    setTime(routeDraft.time);
    setReturnDate(routeDraft.returnDate);
    setReturnTime(routeDraft.returnTime);
    setStops(routeDraft.stops);
    if (routeChanged) {
      routeEditedRef.current = true;
      if (endsChanged) {
        setPlat(null);
        setPlng(null);
        setDlat(null);
        setDlng(null);
      }
      setDistanceKm(null);
      setManualDistance("");
      setSelected(null);
      setAuthOpen(false);
      setReviewOpen(false);
      setCreated(null);
    }
    setTripCheck(null);
    setTripCheckLoading(false);
    setTripWarningOpen(false);
    setTripWarningEditing(false);
    setRouteDraft(null);
    setRouteDraftError(null);
    // Allow the next server verdict to open the modal again, even when the
    // error text is unchanged after the attempted fix.
    tripWarningShown.current = null;
  };

  // Apply a route edited straight from the sidebar card. Coordinates and the
  // searched distance belong to the old ends, so they are cleared: the trip
  // check geocodes the new names and its measured kilometres re-quote fares.
  const applyRouteEnds = (nextPickupRaw: string, nextDropRaw: string) => {
    const nextPickup = nextPickupRaw.trim();
    const nextDrop = tripType === "DAILY" ? "" : nextDropRaw.trim();
    if (!nextPickup) {
      toast.error("Add a pickup location.");
      return;
    }
    if (tripType !== "DAILY" && !nextDrop) {
      toast.error("Add a drop location for this booking type.");
      return;
    }
    if (nextPickup === pickup && nextDrop === routeDrop) return;
    const sp = new URLSearchParams(params.toString());
    setQueryValue(sp, "pickup", nextPickup);
    setQueryValue(sp, "drop", nextDrop);
    sp.delete("plat");
    sp.delete("plng");
    sp.delete("dlat");
    sp.delete("dlng");
    sp.delete("distance_km");
    router.replace(`/cabs/results?${sp.toString()}`, { scroll: false });

    setPickup(nextPickup);
    setDrop(nextDrop);
    setPlat(null);
    setPlng(null);
    setDlat(null);
    setDlng(null);
    setDistanceKm(null);
    setManualDistance("");
    setSelected(null);
    setAuthOpen(false);
    setReviewOpen(false);
    setCreated(null);
    setTripCheck(null);
    setTripCheckLoading(false);
    routeEditedRef.current = true;
    toast.success("Route updated — recalculating fares.");
  };

  // Reset filters to defaults (does NOT touch trip-type, city, or distance).
  const resetFilters = useCallback(() => {
    setSelectedCategories(new Set());
    setSortMode("recommended");
    setMinSeats(1);
    setPriceMin("");
    setPriceMax("");
  }, []);

  const submitBooking = async (
    token: string,
    coupon_code?: string,
    discount_amount?: number,
  ) => {
    if (!selected || !effectiveCityId || !distanceKm) return;
    // A booking always carries a real pickup time. Never fall back to "now":
    // the customer sets the schedule in the review step.
    if (!date || !time) {
      toast.error("Choose a pickup date and time before booking.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await cabService.createBooking({
        city_id: effectiveCityId,
        trip_type: tripType,
        vehicle_category_id: selected.vehicle_category_id,
        ...(selected.cab_model_id ? { cab_model_id: selected.cab_model_id } : {}),
        // A package option names the class it was priced from; the server then
        // prices this exact trip from the card instead of the per-km engine, so
        // the total shown and the total booked are the same arithmetic.
        ...(selected.package
          ? {
              pricing_mode: "PACKAGE" as const,
              vehicle_class: selected.package.vehicle_class,
              km: distanceKm,
              days: selected.package.rental_type === "DAILY" ? selected.package.days : 1,
            }
          : {}),
        pickup_location: pickup,
        pickup_latitude: plat ? Number(plat) : undefined,
        pickup_longitude: plng ? Number(plng) : undefined,
        drop_location: routeDrop || undefined,
        drop_latitude: routeDrop && dlat ? Number(dlat) : undefined,
        drop_longitude: routeDrop && dlng ? Number(dlng) : undefined,
        // Stops are extra legs: the server measures them, so they are part of
        // the distance the customer agreed to.
        ...(stops.length ? { stops } : {}),
        ...(returnToPickup ? { return_to_pickup: true } : {}),
        // +05:30 = the wall-clock time the customer chose, as an exact instant.
        pickup_datetime: `${date}T${time}:00+05:30`,
        return_datetime:
          returnDate && returnTime ? `${returnDate}T${returnTime}:00+05:30` : undefined,
        estimated_distance_km: distanceKm,
        passenger_count: pax,
        special_instructions: notes.trim() || undefined,
        estimated_amount: Number(selected.total) || 0,
        coupon_code: coupon_code || undefined,
        coupon_discount:
          coupon_code && discount_amount && discount_amount > 0
            ? discount_amount
            : undefined,
        offer_slug: offerSlug || undefined,
      });
      setCreated(res);
      setReviewOpen(false);
      if (coupon_code && discount_amount && discount_amount > 0) {
        toast.success(
          `Booking ${res.master_booking_number} created — saved ₹${discount_amount} with ${coupon_code}`,
        );
      } else {
        toast.success(`Booking ${res.master_booking_number} created!`);
      }
      // The success overlay below offers explicit “View my bookings” and
      // close actions — no fragile auto-redirect (it raced the dev-server
      // route compile and left customers stuck on the overlay).
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Booking failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  // ── Schedule / passengers / notes from the review step ────────────────
  // Applied to the results page (the estimate depends on it) and mirrored to
  // the URL so a reload keeps the booked trip. The chosen cab is re-attached
  // by the keepSelection effect once the new quote arrives.
  const applyTripDetails = (next: {
    date: string;
    time: string;
    returnDate: string;
    returnTime: string;
    passengers: number;
    notes: string;
  }, silent = false) => {
    setDate(next.date);
    setTime(next.time);
    setReturnDate(next.returnDate);
    setReturnTime(next.returnTime);
    setPax(next.passengers);
    setNotes(next.notes);
    if (selected) keepSelection.current = optionKey(selected);
    const sp = new URLSearchParams(params.toString());
    setQueryValue(sp, "date", next.date);
    setQueryValue(sp, "time", next.time);
    setQueryValue(sp, "return_date", next.returnDate);
    setQueryValue(sp, "return_time", next.returnTime);
    setQueryValue(sp, "pax", String(next.passengers));
    router.replace(`/cabs/results?${sp.toString()}`, { scroll: false });
    if (!silent) toast.success("Trip details saved — fare updated for the new time.");
  };

  // Sidebar schedule edit: every pick re-quotes the same way the review step
  // does (the chosen cab is re-attached by keepSelection) without the toast.
  const applySchedule = (patch: {
    date?: string;
    time?: string;
    returnDate?: string;
    returnTime?: string;
  }) => {
    applyTripDetails({
      date: patch.date ?? date,
      time: patch.time ?? time,
      returnDate: patch.returnDate ?? returnDate,
      returnTime: patch.returnTime ?? returnTime,
      passengers: pax,
      notes,
    }, true);
  };

  // The cheapest option on screen carries the "best price" mark.
  const bestKey = filteredCategories.length
    ? optionKey(
        filteredCategories.reduce((a, b) => (Number(b.total) < Number(a.total) ? b : a)),
      )
    : null;

  const heading = `Cabs · ${TRIP_LABELS[tripType] ?? tripType}`;
  const sub = [pickup, routeDrop].filter(Boolean).join(" → ") || "Pick a route";
  // The fare engine charges night duty only on per-km categories (the card's
  // package prices are published as-is), but the flag tells the customer the
  // time they picked was priced as a night trip.
  const nightPickup = !!time && isNightClock(time);

  return (
    <div className="min-h-screen overflow-x-hidden bg-gradient-to-b from-primary-50/50 via-white to-white">
      {/* Header bar */}
      <div className="bg-ink text-white">
        <Container size="wide" className="pt-8 pb-7">
          <nav className="text-xs text-white/60 mb-3">
            <button type="button" onClick={() => router.push("/cabs")} className="hover:text-white transition-colors">
              Book a Cab
            </button>
            <span className="mx-2">/</span>
            <span className="text-white/90">Search Results</span>
          </nav>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{heading}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-white/75">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" /> {pickup || "Pickup"}
                </span>
                {routeDrop && (
                  <span className="inline-flex items-center gap-1.5">
                    <Navigation className="h-3.5 w-3.5" /> {routeDrop}
                  </span>
                )}
                {!routeDrop && stops.length > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" /> {stops.length} stop{stops.length > 1 ? "s" : ""}
                  </span>
                )}
                {date && (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" /> {date}
                    <Clock className="h-3.5 w-3.5 ml-1" /> {time}
                  </span>
                )}
                {tripType === "DAILY" && returnDate && (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" /> Rental ends {returnDate}
                    <Clock className="h-3.5 w-3.5 ml-1" /> {returnTime}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5" /> {pax} pax
                </span>
                {nightPickup && (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full bg-accent-500/20 px-2.5 py-0.5 text-[11px] font-bold text-accent-200"
                    title="Pickups between 10 pm and 6 am are priced as night trips; the rate card's night charge is itemised in the fare."
                  >
                    <Moon className="h-3.5 w-3.5" /> Night pickup
                  </span>
                )}
              </div>
            </div>
            {/* On a phone the distance block wraps under the route, so it
                aligns with the text above it instead of floating centred. */}
            <div className="text-left lg:text-right">
              <div className="text-[10px] text-white/60 uppercase tracking-wider lg:text-xs">Trip distance</div>
              <div className="text-lg font-bold text-accent-400 lg:text-xl">
                {effectiveDistance != null ? `${effectiveDistance} km` : "—"}
              </div>
              {/* The drive time is an average-speed estimate, so it is labelled
                  as one — a promise about traffic it cannot keep. */}
              {tripCheck?.duration.minutes != null && (
                <div className="mt-1 text-[11px] font-medium text-white/60">
                  <Clock className="h-3 w-3 inline mr-1 -mt-0.5" />
                  ~{formatMinutes(tripCheck.duration.minutes)}
                  {tripCheck.duration.arrival && (
                    <> · arrives {formatArrival(tripCheck.duration.arrival)}</>
                  )}
                  <span className="ml-1 text-white/40">est.</span>
                </div>
              )}
            </div>
          </div>
        </Container>
      </div>

      {/* Extra bottom room on phones so the chat launcher never sits on the
          last fare card's price row. */}
      <Container size="wide" className="pt-8 pb-28 lg:py-10">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[268px_minmax(0,1fr)] lg:gap-6">
          {/* ── Sidebar: filters + booking type + advance ───────────────── */}
          <MotionGlow color="primary" intensity={0.06} size={420} className="min-w-0 rounded-2xl h-fit lg:sticky lg:top-24">
          {/* From `lg` the card is pinned under the header. Its own body
              scrolls when the filter list is taller than the viewport, so the
              results never slide out from under a card that ends mid-screen. */}
          <aside className="overflow-hidden rounded-2xl border border-ink-7 bg-white shadow-wt-sm lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:[scrollbar-color:#CBD5E1_transparent] lg:[scrollbar-width:thin]">
            {/* Head: title + reset */}
            <div className="flex items-center justify-between gap-2 border-b border-ink-8 bg-gradient-to-r from-ink-9 via-ink-9/60 to-white px-4 py-3">
              <button
                type="button"
                onClick={() => setMobileFiltersOpen((v) => !v)}
                aria-expanded={mobileFiltersOpen}
                aria-controls="results-filters"
                className="flex items-center gap-2 text-sm font-extrabold text-ink lg:pointer-events-none"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-accent-400 to-accent-600 text-white shadow-wt-accent">
                  <ListFilter className="h-3.5 w-3.5" />
                </span>
                Filters
                <ChevronDown
                  className={`h-4 w-4 text-ink-4 transition-transform lg:hidden ${
                    mobileFiltersOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-full bg-white px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-ink-3 ring-1 ring-ink-8 transition-colors hover:text-primary-600 hover:ring-primary-300"
              >
                Reset
              </button>
            </div>

            {!mobileFiltersOpen && (
              <p className="border-b border-ink-8 px-4 py-2 text-[11px] leading-snug text-ink-4 lg:hidden">
                {filteredCategories.length} cab{filteredCategories.length === 1 ? "" : "s"} ·{" "}
                {TRIP_LABELS[tripType] ?? tripType} · {pickup || "Pickup"}
                {routeDrop ? ` → ${routeDrop}` : ""} — tap to change.
              </p>
            )}

            <div
              id="results-filters"
              className={`${mobileFiltersOpen ? "block" : "hidden"} space-y-5 p-4 lg:block`}
            >
            {/* ── Booking type switcher ─────────────────────────── */}
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-ink-3">
                <span className="h-3 w-1 rounded-full bg-accent-500" />
                Booking type
              </h3>
              <div className="grid grid-cols-2 gap-1.5">
                {BOOKING_TYPES.map((code) => {
                  const active = code === tripType;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => changeTripType(code)}
                      /* min-h, not h: "Cab Rent (With Driver)" wraps to three
                         lines in a 260px sidebar and used to spill out of its
                         pill onto the explanatory line below. */
                      className={`min-h-[38px] rounded-xl px-2 py-1.5 text-center text-[10.5px] font-bold uppercase leading-[1.2] tracking-wide ring-1 transition-all ${
                        active
                          ? "bg-gradient-to-br from-primary-600 to-primary-700 text-white ring-primary-700 shadow-wt-sm"
                          : "bg-white text-ink-2 ring-ink-7 hover:bg-ink-9 hover:text-primary-700 hover:ring-primary-300"
                      }`}
                    >
                      {TRIP_LABELS[code] ?? code}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* ── Cab category checkboxes ───────────────────────── */}
            {estimate && options.length > 0 && (
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-ink-3">
                    <span className="h-3 w-1 rounded-full bg-accent-500" />
                    Cab category
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedCategories.size === 0) {
                        // currently "all visible" → clear (hide all)
                        setSelectedCategories(new Set());
                      } else {
                        setSelectedCategories(new Set());
                      }
                    }}
                    className="text-[10px] font-extrabold uppercase tracking-wider text-ink-4 transition-colors hover:text-primary-600"
                  >
                    Clear
                  </button>
                </div>
                <ul className="max-h-60 space-y-1 overflow-y-auto pr-1">
                  {filterFacets.map((c) => {
                    const isAll = selectedCategories.size === 0;
                    const checked = isAll || selectedCategories.has(c.vehicle_category_id);
                    return (
                      <li key={optionKey(c)}>
                        <label className="group flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-ink-9">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setSelectedCategories((prev) => {
                                // prev.size === 0 means "all visible". The first
                                // explicit click seeds the set with everything
                                // *except* the just-toggled one if it was on,
                                // so that toggling individual items stays
                                // intuitive.
                                if (prev.size === 0) {
                                  const all = new Set(filterFacets.map(cc => cc.vehicle_category_id));
                                  if (!e.target.checked) all.delete(c.vehicle_category_id);
                                  return all;
                                }
                                const next = new Set(prev);
                                if (e.target.checked) next.add(c.vehicle_category_id);
                                else next.delete(c.vehicle_category_id);
                                return next;
                              });
                            }}
                            className="h-4 w-4 shrink-0 rounded border-ink-7 text-primary-600 accent-[#F05A22] focus:ring-primary-600/20"
                          />
                          <span className="flex-1 truncate text-xs text-ink-2 group-hover:text-ink">
                            {c.category_name}
                            {c.seating_capacity != null && (
                              <span className="text-ink-4"> · {c.seating_capacity} seats</span>
                            )}
                          </span>
                          <span className="text-[11px] font-bold tabular-nums text-ink-3">
                            {INR(c.total)}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {/* ── Route (pickup / drop, prefilled from the link) ── */}
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-ink-3">
                <span className="h-3 w-1 rounded-full bg-accent-500" />
                Route
              </h3>
              <div className="space-y-2 rounded-xl border border-ink-8 bg-ink-9/60 p-2.5">
                <div>
                  <span className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-4">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Pickup
                  </span>
                  <PlaceAutocompleteInput
                    value={routePickupInput}
                    onChange={setRoutePickupInput}
                    placeholder="Pickup location"
                    ariaLabel="Pickup location"
                    bias={placeBias}
                    fallbackOptions={placeFallbacks}
                    className="h-9 w-full rounded-lg border border-ink-7 bg-white px-2.5 text-xs text-ink placeholder:text-ink-5 focus:border-primary-600 focus:outline-none"
                  />
                </div>
                {tripType !== "DAILY" && (
                  <div>
                    <span className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-4">
                      <span className="h-1.5 w-1.5 rounded-full bg-accent-500" /> Drop
                    </span>
                    <PlaceAutocompleteInput
                      value={routeDropInput}
                      onChange={setRouteDropInput}
                      placeholder="Drop location"
                      ariaLabel="Drop location"
                      bias={placeBias}
                      fallbackOptions={placeFallbacks}
                      className="h-9 w-full rounded-lg border border-ink-7 bg-white px-2.5 text-xs text-ink placeholder:text-ink-5 focus:border-primary-600 focus:outline-none"
                    />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => applyRouteEnds(routePickupInput, routeDropInput)}
                  disabled={
                    routePickupInput.trim() === pickup &&
                    (tripType === "DAILY" || routeDropInput.trim() === routeDrop)
                  }
                  className="h-9 w-full rounded-lg bg-ink text-[11px] font-extrabold uppercase tracking-wider text-white transition-colors hover:bg-primary-700 disabled:opacity-40"
                >
                  Update route
                </button>
              </div>
            </section>

            {/* ── Schedule (re-quotes without opening the review step) ── */}
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-ink-3">
                <span className="h-3 w-1 rounded-full bg-accent-500" />
                Schedule
              </h3>
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-ink-8 bg-ink-9/60 p-2.5">
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold text-ink-4">
                    Pickup date
                  </span>
                  <input
                    type="date"
                    value={date}
                    min={new Date().toISOString().slice(0, 10)}
                    onChange={(e) => applySchedule({ date: e.target.value })}
                    aria-label="Pickup date"
                    className="h-9 w-full rounded-lg border border-ink-7 bg-white px-2 text-xs text-ink focus:border-primary-600 focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold text-ink-4">
                    Pickup time
                  </span>
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => applySchedule({ time: e.target.value })}
                    aria-label="Pickup time"
                    className="h-9 w-full rounded-lg border border-ink-7 bg-white px-2 text-xs text-ink focus:border-primary-600 focus:outline-none"
                  />
                </label>
                {(tripType === "ROUND_TRIP" || tripType === "DAILY") && (
                  <>
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-semibold text-ink-4">
                        {tripType === "DAILY" ? "Rental ends" : "Return date"}
                      </span>
                      <input
                        type="date"
                        value={returnDate}
                        min={date || new Date().toISOString().slice(0, 10)}
                        onChange={(e) => applySchedule({ returnDate: e.target.value })}
                        aria-label={tripType === "DAILY" ? "Rental end date" : "Return date"}
                        className="h-9 w-full rounded-lg border border-ink-7 bg-white px-2 text-xs text-ink focus:border-primary-600 focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-semibold text-ink-4">
                        {tripType === "DAILY" ? "End time" : "Return time"}
                      </span>
                      <input
                        type="time"
                        value={returnTime}
                        onChange={(e) => applySchedule({ returnTime: e.target.value })}
                        aria-label={tripType === "DAILY" ? "Rental end time" : "Return time"}
                        className="h-9 w-full rounded-lg border border-ink-7 bg-white px-2 text-xs text-ink focus:border-primary-600 focus:outline-none"
                      />
                    </label>
                  </>
                )}
              </div>
              {(!date || !time) && (
                <p className="mt-1.5 text-[10px] text-ink-4 leading-snug">
                  Add a pickup date and time to book.
                </p>
              )}
              {date && time && nightPickup && (
                <p className="mt-1.5 flex items-start gap-1 text-[10px] leading-snug text-accent-700">
                  <Moon className="mt-px h-3 w-3 shrink-0" />
                  Night pickup (10 pm–6 am): the night charge on the rate card is added to
                  every cab whose card defines one, and shown as its own line.
                </p>
              )}
            </section>

            {/* ── Stops + trip-type guard ───────────────────────── */}
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-ink-3">
                <span className="h-3 w-1 rounded-full bg-accent-500" />
                Stops
                {tripCheckLoading && <Loader2 className="ml-0.5 h-3 w-3 animate-spin text-ink-4" />}
              </h3>
              <p className="text-[10px] text-ink-4 leading-snug mb-2">
                Places the car visits on the way. Each stop adds its own kilometres.
              </p>
              {stops.length > 0 && (
                <ul className="space-y-1.5 mb-2">
                  {stops.map((s, i) => (
                    <li key={`${s.name}-${i}`} className="flex items-center gap-2 text-xs text-ink-2">
                      <span className="h-5 w-5 shrink-0 rounded-full bg-ink-9 text-[10px] font-bold grid place-items-center text-ink-3">
                        {i + 1}
                      </span>
                      <span className="flex-1 truncate">{s.name}</span>
                      <button
                        type="button"
                        aria-label={`Remove stop ${i + 1}`}
                        onClick={() => setStops((prev) => prev.filter((_, j) => j !== i))}
                        className="text-ink-4 hover:text-red-600 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex gap-1.5">
                <input
                  value={newStop}
                  onChange={(e) => setNewStop(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && newStop.trim()) {
                      e.preventDefault();
                      setStops((prev) => [...prev, { name: newStop.trim() }]);
                      setNewStop("");
                    }
                  }}
                  placeholder="e.g. Konark"
                  className="flex-1 h-9 rounded-lg border border-ink-7 bg-ink-9 px-2.5 text-xs text-ink focus:outline-none focus:border-primary-600 placeholder:text-ink-5"
                />
                <button
                  type="button"
                  disabled={!newStop.trim()}
                  onClick={() => {
                    if (!newStop.trim()) return;
                    setStops((prev) => [...prev, { name: newStop.trim() }]);
                    setNewStop("");
                  }}
                  className="h-9 w-9 grid place-items-center rounded-lg bg-ink text-white disabled:opacity-40"
                  aria-label="Add stop"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              {tripErrors.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTripWarningOpen(true)}
                  className="mt-3 w-full flex items-start gap-1.5 rounded-xl border border-red-200 bg-red-50 p-2.5 text-left text-[11px] font-semibold text-red-700 transition-colors hover:bg-red-100"
                >
                  <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                  <span>
                    Trip type does not match this route.
                    <span className="ml-1 underline underline-offset-2">Review</span>
                  </span>
                </button>
              )}
              {tripErrors.length === 0 && tripHints.length > 0 && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-2.5 space-y-1">
                  {tripHints.slice(0, 3).map((h) => (
                    <div key={h} className="flex items-start gap-1.5 text-[10px] leading-snug text-amber-800">
                      <Info className="h-3 w-3 mt-0.5 shrink-0" />
                      <span>{h}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* ── City / distance ────────────────────────────────── */}
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.12em] text-ink-3">
                <span className="h-3 w-1 rounded-full bg-accent-500" />
                City &amp; distance
              </h3>
              <div className="space-y-2 rounded-xl border border-ink-8 bg-ink-9/60 p-2.5">
                <select
                  value={effectiveCityId ?? ""}
                  onChange={(e) => setCityId(e.target.value ? Number(e.target.value) : null)}
                  aria-label="City"
                  className="h-9 w-full rounded-lg border border-ink-7 bg-white px-2.5 text-xs text-ink focus:border-primary-600 focus:outline-none"
                >
                  <option value="">Select city</option>
                  {cities.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <input
                      type="number"
                      min={1}
                      value={manualDistance}
                      placeholder={distanceKm != null ? `${distanceKm}` : "Enter distance"}
                      onChange={(e) => setManualDistance(e.target.value)}
                      aria-label="Distance in km"
                      className="h-9 w-full rounded-lg border border-ink-7 bg-white pl-2.5 pr-9 text-xs text-ink placeholder:text-ink-5 focus:border-primary-600 focus:outline-none"
                    />
                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-ink-4">
                      km
                    </span>
                  </div>
                  {distanceKm != null && !manualDistance && (
                    <span className="rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-extrabold uppercase tracking-wide text-emerald-700 ring-1 ring-emerald-200">
                      Auto
                    </span>
                  )}
                </div>
                <p className="text-[10px] leading-snug text-ink-4">
                  A typed distance changes the on-screen breakdown only — the server quote uses the measured route.
                </p>
              </div>
            </section>

            {/* ── Advance filter (collapsible) ──────────────────── */}
            <section className="border-t border-ink-8 pt-4">
              <button
                type="button"
                onClick={() => setShowAdvance(v => !v)}
                aria-expanded={showAdvance}
                className="flex w-full items-center justify-between text-[11px] font-extrabold uppercase tracking-[0.12em] text-ink-3 transition-colors hover:text-ink"
              >
                <span className="flex items-center gap-1.5">
                  <span className="h-3 w-1 rounded-full bg-accent-500" />
                  More filters
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${showAdvance ? "rotate-180" : ""}`}
                />
              </button>

              {showAdvance && (
                <div className="mt-3 space-y-4">
                  {/* Sort */}
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-ink-4 mb-1.5">
                      Sort by
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {([
                        ["recommended", "Recommended"],
                        ["price_asc",  "Price ↑"],
                        ["price_desc", "Price ↓"],
                      ] as const).map(([value, label]) => {
                        const active = sortMode === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            onClick={() => setSortMode(value)}
                            className={`h-8 rounded-md text-[11px] font-semibold transition-colors ${
                              active
                                ? "bg-ink text-white"
                                : "bg-ink-9 text-ink-3 hover:bg-ink-8"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Min seats */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-ink-4">
                        Seats
                      </span>
                      <span className="text-[11px] font-semibold text-ink-2 tabular-nums">
                        ≥ {minSeats}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={maxSeats}
                      value={minSeats}
                      onChange={(e) => setMinSeats(Number(e.target.value))}
                      className="w-full accent-[#F05A22]"
                    />
                    <div className="flex justify-between text-[10px] text-ink-4">
                      <span>1</span>
                      <span>{maxSeats}</span>
                    </div>
                  </div>

                  {/* Price range */}
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-ink-4 mb-1.5">
                      Price range (₹)
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="number"
                        min={0}
                        value={priceMin}
                        onChange={(e) => setPriceMin(e.target.value === "" ? "" : Number(e.target.value))}
                        placeholder="Min"
                        className="h-9 rounded-lg border border-ink-7 bg-ink-9 px-2.5 text-xs text-ink focus:outline-none focus:border-primary-600 placeholder:text-ink-5"
                      />
                      <input
                        type="number"
                        min={0}
                        value={priceMax}
                        onChange={(e) => setPriceMax(e.target.value === "" ? "" : Number(e.target.value))}
                        placeholder="Max"
                        className="h-9 rounded-lg border border-ink-7 bg-ink-9 px-2.5 text-xs text-ink focus:outline-none focus:border-primary-600 placeholder:text-ink-5"
                      />
                    </div>
                    {(priceMin !== "" || priceMax !== "") && (
                      <p className="mt-1 text-[10px] text-ink-4 tabular-nums">
                        {priceMin === "" ? "Any" : INR(priceMin)} – {priceMax === "" ? "Any" : INR(priceMax)}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* ── Edit search ────────────────────────────────────── */}
            <button
              type="button"
              onClick={() => router.push("/cabs")}
              className="h-10 w-full rounded-xl border border-ink-7 bg-white text-xs font-bold text-ink-2 transition-colors hover:border-primary-300 hover:bg-ink-9 hover:text-primary-700"
            >
              ← Edit search
            </button>
            </div>
          </aside>
          </MotionGlow>

          {/* ── Results ─────────────────────────────────────── */}
          {/* min-w-0: a grid item defaults to min-width:auto, so one wide
              child (a fare row, a select's option text) used to stretch the
              column past the phone screen and scroll the whole page. */}
          <main className="min-w-0">
            {outOfAreaPick && (
              <OutOfServiceAreaNotice area={outOfAreaPick} className="mb-4" />
            )}
            {error && !estimate && (
              <div className="bg-white border border-ink-7 rounded-2xl p-10 text-center">
                <SearchX className="h-10 w-10 text-ink-4 mx-auto mb-4" />
                <h3 className="text-lg font-bold text-ink">{error}</h3>
                <p className="mt-2 text-sm text-ink-3">
                  {effectiveCityId == null
                    ? "Pick a city from the sidebar to see fares."
                    : effectiveDistance == null
                      ? "Enter a distance to see fares."
                      : "No cab category has pricing for this route yet."}
                </p>
              </div>
            )}

            {loading && (
              <div className="space-y-4">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="bg-white border border-ink-7 rounded-2xl p-6 animate-pulse">
                    <div className="h-5 w-40 bg-ink-8 rounded-lg mb-4" />
                    <div className="grid grid-cols-3 gap-3">
                      <div className="h-4 bg-ink-8 rounded" />
                      <div className="h-4 bg-ink-8 rounded" />
                      <div className="h-4 bg-ink-8 rounded" />
                    </div>
                    <div className="h-9 w-28 bg-ink-8 rounded-xl mt-5 ml-auto" />
                  </div>
                ))}
              </div>
            )}

            {!loading && estimate && filteredCategories.length === 0 && (
              <div className="bg-white border border-ink-7 rounded-2xl p-10 text-center">
                <SearchX className="h-10 w-10 text-ink-4 mx-auto mb-4" />
                <h3 className="text-lg font-bold text-ink">No cabs match your filters</h3>
                <p className="mt-2 text-sm text-ink-3">
                  Try clearing a category, lowering the seat count, or widening the price range.
                </p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-4 inline-flex items-center gap-2 h-10 px-5 rounded-xl text-white text-sm font-bold shadow-[0_4px_20px_rgba(240,90,34,0.40)]"
                  style={{ background: "linear-gradient(135deg,#F05A22,#E04A12)" }}
                >
                  <RotateCcw className="h-4 w-4" /> Reset filters
                </button>
              </div>
            )}

            {!loading && estimate && filteredCategories.length > 0 && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-2 rounded-full bg-emerald-600 px-3.5 py-1.5 text-[11px] font-extrabold uppercase tracking-wide text-white">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-200" />
                    {TRIP_LABELS[tripType] ?? tripType}
                  </span>
                  <span className="text-[13px] font-semibold text-ink-3">
                    {filteredCategories.length} vehicle{filteredCategories.length === 1 ? "" : "s"} available
                  </span>
                </div>
                {/* A <select>'s intrinsic width is its longest option, which
                    "Price — Low to High" pushed wider than a phone screen and
                    made the whole page scroll sideways. min-w-0 lets it shrink. */}
                <label className="inline-flex w-full min-w-0 items-center gap-2 rounded-xl border border-ink-7 bg-white px-3 py-2 sm:w-auto">
                  <span className="shrink-0 text-[10px] font-extrabold uppercase tracking-wider text-ink-4">Sort by</span>
                  <select
                    value={sortMode}
                    onChange={e => setSortMode(e.target.value as SortMode)}
                    className="min-w-0 flex-1 cursor-pointer appearance-none bg-transparent text-[13px] font-bold text-ink focus:outline-none sm:flex-none"
                  >
                    <option value="recommended">Recommended</option>
                    <option value="price_asc">Price — Low to High</option>
                    <option value="price_desc">Price — High to Low</option>
                  </select>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-4" />
                </label>
              </div>
            )}

            {filteredCategories.map((cat) => (
              <CabCard
                key={optionKey(cat)}
                cat={cat}
                isBest={bestKey === optionKey(cat)}
                distanceKm={effectiveDistance ?? 0}
                onBook={() => {
                  // The server has already said this trip type does not match the
                  // places (a Local ending in another city). Letting the customer
                  // reach the payment step would only fail at create-booking.
                  if (tripBlocked) {
                    setTripWarningOpen(true);
                    return;
                  }
                  setSelected(cat);
                  if (auth.user) {
                    // Already signed in — skip the auth modal. Jump straight
                    // to profile completion (if still needed) or the review
                    // step, keeping `selected` so the review modal renders.
                    void auth.checkProfileCompletion().then(() => {
                      if (useAuth.getState().hasCompleteProfile) {
                        setReviewOpen(true);
                      } else {
                        setProfileOpen(true);
                      }
                    });
                  } else {
                    setAuthOpen(true);
                  }
                }}
              />
            ))}
          </main>
        </div>
      </Container>

      {/* ── Auth gate ─────────────────────────────────────── */}
      <BookingAuthGate
        open={authOpen}
        onClose={() => {
          setAuthOpen(false);
          setSelected(null);
        }}
        onAuthenticated={async () => {
          // After auth, check if the profile needs completion (mobile or name).
          // If yes, show ProfileCompletionModal before the review modal so
          // the user can finish registration before booking.
          setAuthOpen(false);
          await auth.checkProfileCompletion();
          // Read the freshly-computed flag from the store — the closure's
          // `auth` snapshot predates the checkProfileCompletion await, so a
          // direct read here would see the pre-check value.
          if (!useAuth.getState().hasCompleteProfile) {
            setProfileOpen(true);
            return;
          }
          setReviewOpen(true);
        }}
        heading="Confirm your booking"
        subheading={
          selected
            ? `${selected.cab_model_name ?? selected.category_name} · ${INR(selected.total)} for ${effectiveDistance ?? "—"} km`
            : undefined
        }
      />

      {/* ── Profile completion (mobile / name) ────────────── */}
      <ProfileCompletionModal
        open={profileOpen}
        onClose={() => {
          setProfileOpen(false);
          setSelected(null);
        }}
        initialEmail={auth.user?.email}
        initialMobile={auth.user?.phone}
        initialName={auth.user?.name}
        onComplete={() => {
          // Profile saved — close this modal and continue to the review
          // step. Do NOT clear `selected` here (that's an abort action in
          // onClose): the review modal only renders while `selected` is set.
          setProfileOpen(false);
          setReviewOpen(true);
        }}
      />

      {/* ── Review + coupon + book ────────────────────────── */}
      {selected && effectiveCityId && (
        <BookingReviewModal
          open={reviewOpen}
          onClose={() => {
            setReviewOpen(false);
            setSelected(null);
          }}
          selected={selected}
          bookingDraft={{
            city_id: effectiveCityId,
            trip_type: tripType,
            pickup_location: pickup,
            pickup_latitude: plat ? Number(plat) : undefined,
            pickup_longitude: plng ? Number(plng) : undefined,
            drop_location: routeDrop || undefined,
            drop_latitude: routeDrop && dlat ? Number(dlat) : undefined,
            drop_longitude: routeDrop && dlng ? Number(dlng) : undefined,
            ...(stops.length ? { stops } : {}),
            pickup_datetime:
              date && time ? `${date}T${time}:00+05:30` : new Date().toISOString(),
            return_datetime:
              returnDate && returnTime ? `${returnDate}T${returnTime}:00+05:30` : undefined,
          }}
          pickupLabel={pickup}
          dropLabel={routeDrop || undefined}
          pickupDate={date}
          pickupTime={time}
          returnDate={returnDate}
          returnTime={returnTime}
          needsReturn={tripType === "ROUND_TRIP" || tripType === "DAILY"}
          passengerCount={pax}
          maxPassengers={selected.seating_capacity ?? 7}
          notes={notes}
          onTripChange={applyTripDetails}
          submitting={submitting}
          initialCoupon={offerCoupon || undefined}
          offerTitle={offerName || undefined}
          onConfirm={async ({ coupon_code, discount_amount }) => {
            // Coupon preview is wired to the server: create-booking
            // re-validates against the recomputed amount and persists
            // coupon_code / coupon_discount + a coupon_usages row, so
            // close-trip + invoice math picks it up.
            const token = localStorage.getItem("wt_customer_access") ?? "";
            if (!token) {
              toast.error("Your session expired. Please sign in again.");
              setReviewOpen(false);
              setAuthOpen(true);
              return;
            }
            await submitBooking(token, coupon_code, discount_amount);
          }}
        />
      )}

      {/* ── Trip-type mismatch warning / route editor ─────── */}
      {tripWarningOpen && tripErrors.length > 0 && (
        <div
          className="fixed inset-0 z-[700] flex items-center justify-center p-4 bg-[#0B1B3B]/60 backdrop-blur-sm"
          role="presentation"
          onClick={closeTripWarning}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="trip-warning-title"
            className={`bg-white rounded-3xl shadow-2xl w-full relative max-h-[92vh] overflow-y-auto ${
              tripWarningEditing ? "max-w-lg p-5 sm:p-7" : "max-w-md p-6 sm:p-8"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={closeTripWarning}
              className="absolute right-4 top-4 h-9 w-9 rounded-xl hover:bg-ink-9 flex items-center justify-center text-ink-4 hover:text-ink transition-colors"
              aria-label="Close trip warning"
            >
              <X className="h-5 w-5" />
            </button>

            {tripWarningEditing && routeDraft ? (
              <>
                <div className="flex items-start gap-3 pr-10">
                  <div className="h-11 w-11 shrink-0 rounded-xl bg-primary-50 text-primary-600 grid place-items-center">
                    <MapPin className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 id="trip-warning-title" className="text-lg font-extrabold text-ink">
                      Edit trip details
                    </h3>
                    <p className="mt-0.5 text-xs text-ink-4">
                      Update the route for a {TRIP_LABELS[tripType] ?? tripType} booking.
                    </p>
                  </div>
                </div>

                <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs leading-relaxed text-red-800">
                  {tripErrors[0]}
                </div>

                <div className="mt-4 space-y-3.5">
                  <label className="block">
                    <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-ink-4">
                      Pickup
                    </span>
                    <PlaceAutocompleteInput
                      value={routeDraft.pickup}
                      onChange={(v) => updateRouteDraft({ pickup: v })}
                      placeholder="Pickup location"
                      ariaLabel="Pickup location"
                      bias={placeBias}
                      fallbackOptions={placeFallbacks}
                      className="h-10 w-full rounded-lg border border-ink-7 bg-ink-9 px-3 text-sm text-ink focus:border-primary-600 focus:outline-none"
                    />
                  </label>

                  {tripType !== "DAILY" && (
                    <label className="block">
                      <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-ink-4">
                        {tripType === "ROUND_TRIP" ? "Destination / return from" : "Drop"}
                      </span>
                      <PlaceAutocompleteInput
                        value={routeDraft.drop}
                        onChange={(v) => updateRouteDraft({ drop: v })}
                        placeholder="Drop location"
                        ariaLabel={tripType === "ROUND_TRIP" ? "Destination" : "Drop location"}
                        bias={placeBias}
                        fallbackOptions={placeFallbacks}
                        className="h-10 w-full rounded-lg border border-ink-7 bg-ink-9 px-3 text-sm text-ink focus:border-primary-600 focus:outline-none"
                      />
                    </label>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-ink-4">
                        Pickup date
                      </span>
                      <input
                        type="date"
                        value={routeDraft.date}
                        onChange={(e) => updateRouteDraft({ date: e.target.value })}
                        className="h-10 w-full rounded-lg border border-ink-7 bg-ink-9 px-2.5 text-xs text-ink focus:border-primary-600 focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-ink-4">
                        Pickup time
                      </span>
                      <input
                        type="time"
                        value={routeDraft.time}
                        onChange={(e) => updateRouteDraft({ time: e.target.value })}
                        className="h-10 w-full rounded-lg border border-ink-7 bg-ink-9 px-2.5 text-xs text-ink focus:border-primary-600 focus:outline-none"
                      />
                    </label>
                  </div>

                  {(tripType === "ROUND_TRIP" || tripType === "DAILY") && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                      <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-800">
                        <Clock className="h-3 w-3" />
                        {tripType === "ROUND_TRIP" ? "Return" : "Rental ends"} (required)
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="date"
                          aria-label={tripType === "ROUND_TRIP" ? "Return date" : "Rental end date"}
                          value={routeDraft.returnDate}
                          min={routeDraft.date || undefined}
                          onChange={(e) => updateRouteDraft({ returnDate: e.target.value })}
                          className="h-10 w-full rounded-lg border border-amber-300 bg-white px-2.5 text-xs text-ink focus:border-amber-500 focus:outline-none"
                        />
                        <input
                          type="time"
                          aria-label={tripType === "ROUND_TRIP" ? "Return time" : "Rental end time"}
                          value={routeDraft.returnTime}
                          onChange={(e) => updateRouteDraft({ returnTime: e.target.value })}
                          className="h-10 w-full rounded-lg border border-amber-300 bg-white px-2.5 text-xs text-ink focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                      <p className="mt-1.5 text-[10px] leading-snug text-amber-800/80">
                        {tripType === "ROUND_TRIP"
                          ? "The return leg and driver allowance are priced from this."
                          : "A Cab Rent is billed in 24-hour days from pickup to this time."}
                      </p>
                    </div>
                  )}

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-ink-4">
                        Stops <span className="font-medium normal-case tracking-normal text-ink-4">· optional</span>
                      </span>
                      {routeDraft.stops.length > 0 && (
                        <span className="text-[10px] font-semibold text-ink-4">
                          {routeDraft.stops.length} stop{routeDraft.stops.length > 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                    {routeDraft.stops.length > 0 && (
                      <ul className="mb-2 space-y-1.5">
                        {routeDraft.stops.map((s, i) => (
                          <li
                            key={`${s.name}-${i}`}
                            className="flex items-center gap-2 rounded-lg border border-ink-8 bg-ink-9 px-2.5 py-1.5 text-xs text-ink-2"
                          >
                            <span className="h-5 w-5 shrink-0 rounded-full bg-white text-[10px] font-bold grid place-items-center text-ink-3">
                              {i + 1}
                            </span>
                            <span className="flex-1 truncate">{s.name}</span>
                            <button
                              type="button"
                              aria-label={`Remove stop ${i + 1}`}
                              onClick={() =>
                                updateRouteDraft({
                                  stops: routeDraft.stops.filter((_, j) => j !== i),
                                })
                              }
                              className="text-ink-4 hover:text-red-600 transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="flex gap-1.5">
                      <PlaceAutocompleteInput
                        value={routeDraft.newStop}
                        onChange={(v) => updateRouteDraft({ newStop: v })}
                        onEnterWithoutSuggestion={addDraftStop}
                        placeholder="Add a stop, e.g. Konark"
                        ariaLabel="Add a stop"
                        bias={placeBias}
                        fallbackOptions={placeFallbacks}
                        className="h-9 flex-1 rounded-lg border border-ink-7 bg-ink-9 px-2.5 text-xs text-ink focus:border-primary-600 focus:outline-none placeholder:text-ink-5"
                      />
                      <button
                        type="button"
                        disabled={!routeDraft.newStop.trim()}
                        onClick={addDraftStop}
                        className="h-9 w-9 shrink-0 grid place-items-center rounded-lg bg-ink text-white disabled:opacity-40"
                        aria-label="Add stop"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {routeDraftError && (
                    <p className="flex items-start gap-1.5 rounded-lg bg-red-50 p-2.5 text-xs font-medium text-red-700">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      {routeDraftError}
                    </p>
                  )}
                </div>

                <div className="mt-5 flex gap-2">
                  <button
                    type="button"
                    onClick={cancelRouteEdit}
                    className="h-11 flex-1 rounded-xl border border-ink-7 text-sm font-semibold text-ink-2 hover:bg-ink-9 transition-colors"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={saveRouteEdit}
                    className="h-11 flex-[1.4] rounded-xl text-white font-bold text-sm transition-all hover:-translate-y-0.5 shadow-[0_4px_20px_rgba(240,90,34,0.40)]"
                    style={{ background: "linear-gradient(135deg,#F05A22,#E04A12)" }}
                  >
                    Save changes
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mx-auto mb-4 h-14 w-14 rounded-full bg-red-100 flex items-center justify-center">
                  <AlertTriangle className="h-7 w-7 text-red-600" />
                </div>
                <h3
                  id="trip-warning-title"
                  className="text-xl font-extrabold text-ink text-center"
                >
                  This trip does not match “{TRIP_LABELS[tripType] ?? tripType}”
                </h3>
                <p className="mt-2 text-sm text-ink-3 text-center">
                  Change the booking type or edit the route before you book.
                </p>
                <ul className="mt-4 space-y-2">
                  {tripErrors.map((error) => (
                    <li
                      key={error}
                      className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs leading-relaxed text-red-800"
                    >
                      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                      <span>{error}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-6 space-y-3">
                  {tripCheck?.detected_type && tripCheck.detected_type !== tripType && (
                    <button
                      type="button"
                      onClick={() => {
                        setTripWarningOpen(false);
                        changeTripType(tripCheck.detected_type as BookingType);
                      }}
                      className="w-full h-12 rounded-xl text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-all hover:-translate-y-0.5 shadow-[0_4px_20px_rgba(240,90,34,0.40)]"
                      style={{ background: "linear-gradient(135deg,#F05A22,#E04A12)" }}
                    >
                      <ArrowRight className="h-4 w-4" />
                      Change to {TRIP_LABELS[tripCheck.detected_type] ?? tripCheck.detected_type}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={startRouteEdit}
                    className="w-full h-11 rounded-xl border border-ink-7 text-sm font-semibold text-ink-2 hover:bg-ink-9 transition-colors"
                  >
                    Edit route
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Success overlay ───────────────────────────────── */}
      {created && (
        <div className="fixed inset-0 z-[600] flex items-center justify-center p-4 bg-[#0B1B3B]/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-8 text-center relative">
            <button
              type="button"
              onClick={() => setCreated(null)}
              className="absolute right-4 top-4 h-9 w-9 rounded-xl hover:bg-ink-9 flex items-center justify-center text-ink-4 hover:text-ink transition-colors"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="mx-auto mb-4 h-16 w-16 rounded-full bg-emerald-100 flex items-center justify-center">
              <CheckCircle2 className="h-9 w-9 text-emerald-600" />
            </div>
            <h3 className="text-xl font-extrabold text-ink">Booking created!</h3>
            <p className="mt-2 text-sm text-ink-3">
              Your cab request is with our team — track it from your bookings page.
            </p>
            <div className="mt-4 rounded-xl bg-ink-9 border border-ink-7 p-4 text-left space-y-1">
              <div className="flex justify-between text-sm">
                <span className="text-ink-4">Booking</span>
                <span className="font-semibold text-ink">{created.master_booking_number}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-ink-4">Cab</span>
                <span className="font-semibold text-ink">{created.cab_booking_number}</span>
              </div>
            </div>
            {submitting && (
              <span className="mt-4 inline-flex items-center gap-2 text-sm text-ink-4">
                <Loader2 className="h-4 w-4 animate-spin" /> Confirming payment…
              </span>
            )}
            <div className="mt-6 space-y-3">
              <button
                type="button"
                onClick={() => router.push("/bookings")}
                className="w-full h-12 rounded-xl text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-all hover:-translate-y-0.5 shadow-[0_4px_20px_rgba(240,90,34,0.40)]"
                style={{ background: "linear-gradient(135deg,#F05A22,#E04A12)" }}
              >
                <ArrowRight className="h-4 w-4" /> View my bookings
              </button>
              <button
                type="button"
                onClick={() => setCreated(null)}
                className="w-full text-sm text-ink-4 hover:text-ink-2 font-medium"
              >
                Continue browsing
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Cab card ───────────────────────────────────────────────────────────────
function CabCard({
  cat, distanceKm, onBook, isBest = false,
}: {
  cat: FareBreakdownItem;
  distanceKm: number;
  onBook: () => void;
  /** Cheapest option in the current list — the card marks it. */
  isBest?: boolean;
}) {
  // Per migration 0049 — the distance-charge line is shaped by the
  // pricing rule's driver_allowance_type and the trip's trip_type:
  //
  //   - LOCAL / AIRPORT (package-style): the first ``minimum_km`` km are
  //     included in the base fare; only km above that are billed per km.
  //   - OUTSTATION / ONE_WAY / ROUND_TRIP (billable-minimum): the per-km
  //     rate applies to MAX(actual_km, minimum_km) — a 65 km trip on a
  //     100 km minimum still bills 100 km.
  //
  // A card-priced option carries its package; the rows then are the package
  // price and its overflow, not a per-km computation.
  const pkg = cat.package;
  // Tax wording follows the admin's GST switch, not a hard-coded claim.
  const tax = useTaxConfig();

  // The backend is the source of truth (single calculate_fare function),
  // but we render the matching breakdown rows so the customer sees the
  // same math the backend ran.
  const actualKm = Math.max(0, distanceKm);

  // Migration-0049 fields are now typed on FareBreakdownItem, with safe
  // fallbacks for pre-migration breakdowns that predate the columns.
  const daType = cat.driver_allowance_type ?? "PER_TRIP";
  const tripDays = cat.trip_days ?? 1;
  // Heuristic for OUTSTATION-family trips: PER_DAY / PER_KM allowance
  // types are typically only used for OUTSTATION / ROUND_TRIP in the
  // BRD, and a multi-day trip is by definition ROUND_TRIP. This matches
  // the legacy rule where PER_TRIP + 1-day = LOCAL/AIRPORT.
  const isOutstation = daType !== "PER_TRIP" || tripDays > 1;

  // The package-style "extra km" is the km above the minimum — only
  // meaningful for LOCAL / AIRPORT.
  const extraKm = Math.max(0, actualKm - cat.minimum_km);
  // The billable_km is what the backend used for the distance line.
  const billableKm = cat.billable_km ?? (
    isOutstation ? Math.max(actualKm, cat.minimum_km) : extraKm
  );

  // Show rows exactly as the backend computes them. Frontend does NOT
  // recompute the fare — single source of truth is `calculate_fare_breakdown`.
  const rows: { label: ReactNode; value: ReactNode }[] = [];

  if (pkg) {
    rows.push({
      label: `Package (${pkg.included_hours}h / ${pkg.included_km}km${pkg.days > 1 ? ` × ${pkg.days} days` : ""})`,
      value: INR(pkg.price),
    });
    if (Number(pkg.extra_hours) > 0) {
      rows.push({
        label: `Extra hours (${Number(pkg.extra_hours)}h × ${INR(pkg.extra_hour_rate)})`,
        value: INR(pkg.extra_hour_charge),
      });
    }
    if (Number(pkg.extra_km) > 0) {
      rows.push({
        label: `Extra km (${Number(pkg.extra_km)}km × ${INR(pkg.extra_km_rate)})`,
        value: INR(pkg.extra_km_charge),
      });
    }
    rows.push({
      label: "Driver allowance",
      value:
        Number(pkg.driver_allowance) > 0
          ? INR(pkg.driver_allowance)
          : <span className="text-ink-4 font-medium">Included</span>,
    });
    // Night duty is part of the published card now, so the package breakdown
    // carries the same line the per-km rows do.
    if (Number(pkg.night_charge) > 0) {
      rows.push({ label: "Night pickup", value: INR(pkg.night_charge) });
    }
    if (Number(pkg.midnight_charge) > 0) {
      rows.push({ label: "Midnight return", value: INR(pkg.midnight_charge) });
    }
  } else {

  rows.push({ label: "Base fare", value: INR(cat.base_fare) });

  if (isOutstation) {
    // OUTSTATION / ONE_WAY / ROUND_TRIP: "Billable distance" rows.
    rows.push({
      label: "Billable distance",
      value: (
        <span className="text-ink-4 font-medium">
          {INR(cat.per_km_rate)}/km
        </span>
      ),
    });
    if (actualKm < cat.minimum_km) {
      // Customer travelled UNDER the minimum — minimum wins, the actual
      // figure is informational.
      rows.push({
        label: (
          <>
            Actual <span className="text-ink-4 font-normal">({actualKm.toFixed(0)} km)</span>
          </>
        ),
        value: (
          <span className="text-ink-4 font-medium">—</span>
        ),
      });
      rows.push({
        label: (
          <>
            Minimum <span className="text-ink-4 font-normal">({cat.minimum_km} km)</span>
          </>
        ),
        value: INR(cat.per_km_rate * cat.minimum_km),
      });
    } else {
      rows.push({
        label: (
          <>
            Actual <span className="text-ink-4 font-normal">({actualKm.toFixed(0)} km)</span>
          </>
        ),
        value: INR(cat.per_km_rate * billableKm),
      });
    }
  } else {
    // LOCAL / AIRPORT: legacy "First N km included" + "Per extra km".
    rows.push({
      label: `First ${cat.minimum_km} km`,
      value: <span className="text-ink-4 font-medium">Included</span>,
    });
    rows.push({
      label: (
        <>
          Per extra km
          {extraKm > 0 && (
            <span className="text-ink-4 font-normal">
              {" "}({INR(cat.per_km_rate)}/km × {extraKm} km)
            </span>
          )}
        </>
      ),
      value: extraKm > 0
        ? INR(cat.distance_charge)
        : <span className="text-ink-4 font-medium">—</span>,
    });
  }

  // Driver-allowance row: label varies by ``driver_allowance_type``.
  if (daType === "NONE") {
    // Allowance is suppressed — show an "Included" badge so the customer
    // knows the line exists but is zero for this rule.
    rows.push({
      label: "Driver allowance",
      value: <span className="text-ink-4 font-medium">Included</span>,
    });
  } else if (daType === "PER_DAY") {
    rows.push({
      label: (
        <>
          Driver allowance
          {tripDays > 1 && (
            <span className="text-ink-4 font-normal">
              {" "}({INR(Number(cat.driver_allowance) / tripDays)}/day × {tripDays} days)
            </span>
          )}
        </>
      ),
      value: Number(cat.driver_allowance) > 0
        ? INR(cat.driver_allowance)
        : <span className="text-ink-4 font-medium">Included</span>,
    });
  } else if (daType === "PER_KM") {
    rows.push({
      label: (
        <>
          Driver allowance
          {billableKm > 0 && (
            <span className="text-ink-4 font-normal">
              {" "}({INR(Number(cat.driver_allowance) / billableKm)}/km × {billableKm} km)
            </span>
          )}
        </>
      ),
      value: Number(cat.driver_allowance) > 0
        ? INR(cat.driver_allowance)
        : <span className="text-ink-4 font-medium">Included</span>,
    });
  } else {
    // PER_TRIP (legacy default).
    rows.push({
      label: "Driver allowance",
      value: Number(cat.driver_allowance) > 0
        ? INR(cat.driver_allowance)
        : <span className="text-ink-4 font-medium">Included</span>,
    });
  }

  if (Number(cat.night_charge_applied) > 0) {
    rows.push({
      label: "Night charge",
      value: INR(cat.night_charge_applied),
    });
  }

  }

  const isCityPrice = cat.source === "city_specific";

  // Advance collection is a platform switch, not a per-card fact: while it is
  // off this card must not offer one (see lib/usePaymentConfig).
  const payment = usePaymentConfig();
  const advanceAmount =
    payment.advanceEnabled && Number(cat.total) > 0
      ? Math.max(1, Math.round((Number(cat.total) * payment.advancePercent) / 100))
      : 0;

  // What the customer is covered for: a package's own allowance, or the
  // kilometres included in a per-km category's base fare.
  const coveredHours = pkg ? Number(pkg.included_hours) : 0;
  const coveredKm = pkg ? Number(pkg.included_km) : cat.minimum_km;
  const extraKmRate = pkg ? Number(pkg.extra_km_rate) : Number(cat.per_km_rate);
  const extraHourRate = pkg ? Number(pkg.extra_hour_rate) : 0;
  const includedLine = pkg
    ? `Covered for ${coveredHours} Hrs${coveredKm ? ` & ${coveredKm} Kms` : ""}`
    : `Covered for ${coveredKm} Kms`;
  const tollsIncluded = !!pkg?.toll_included && !!pkg?.parking_included;

  const detailHref = cat.cab_model_slug
    ? `/cabs/cars/${cat.cab_model_slug}`
    : `/cabs/cars/category/${categorySlug(cat.category_name)}`;

  return (
    <div className="mb-4 overflow-hidden rounded-2xl border border-ink-7 bg-white shadow-wt-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-wt-lg lg:mb-5">
      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr_280px]">
        {/* ── Left: the car and what it covers ───────────────────── */}
        <div className="p-4 lg:border-r lg:border-ink-8 lg:p-5">
          <div className="flex flex-wrap items-center gap-1.5">
            {isBest && (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white">
                <Zap className="h-3 w-3" /> Hot deal
              </span>
            )}
            <span className="rounded-md bg-ink px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white">
              {cat.category_name}
            </span>
          </div>

          <div className="mt-3 flex h-24 items-center justify-center rounded-xl bg-gradient-to-b from-ink-9 to-white lg:h-28">
            {cat.image_url || cat.icon_url ? (
              <Image
                src={(cat.image_url ?? cat.icon_url) as string}
                alt={cat.cab_model_name ?? cat.category_name ?? "Cab"}
                width={220}
                height={112}
                className="h-20 w-auto object-contain lg:h-24"
              />
            ) : (
              <Car className="h-12 w-12 text-ink-4" />
            )}
          </div>

          <h3 className="mt-2.5 text-base font-extrabold leading-snug text-ink lg:mt-3 lg:text-[17px]">
            <Link href={detailHref} className="hover:text-primary-700 hover:underline">
              {cat.cab_model_name ?? cat.category_name}
            </Link>
          </h3>
          {(cat.cab_model_name || cat.vehicle_models) && (
            <p className="mt-0.5 text-xs text-ink-4">
              {cat.cab_model_name ? cat.category_name : cat.vehicle_models}
            </p>
          )}

          <div className="mt-2.5 grid grid-cols-2 gap-x-2 gap-y-1.5 text-xs text-ink-3">
            {cat.seating_capacity != null && (
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-ink-4" /> {cat.seating_capacity} Seats
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <Luggage className="h-3.5 w-3.5 text-ink-4" /> {coveredKm} Km
            </span>
            <span
              className="inline-flex items-center gap-1.5"
              title="Prices come from this city's own rate card when it has one."
            >
              <ShieldCheck className="h-3.5 w-3.5 text-ink-4" />
              {isCityPrice ? "City price" : "Default price"}
            </span>
            {pkg && (
              <span className="inline-flex items-center gap-1.5">
                <Info className="h-3.5 w-3.5 text-ink-4" />
                {tollsIncluded ? "Toll included" : "Toll extra"}
              </span>
            )}
          </div>

          <div className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
            <ShieldCheck className="h-3.5 w-3.5" /> {includedLine}
          </div>
        </div>

        {/* ── Middle: the fare, line by line ─────────────────────── */}
        <div className="min-w-0 border-t border-ink-8 p-4 lg:border-t-0 lg:p-5">
          <div className="flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-wide text-ink-2">
            <ReceiptText className="h-4 w-4 text-ink-4" /> Fare breakdown
          </div>

          <div className="mt-1.5 divide-y divide-ink-8">
            {rows.map((row, i) => (
              <div key={i} className="flex items-center justify-between gap-3 py-1.5 text-[12.5px] lg:py-2 lg:text-[13px]">
                <span className="text-ink-3">{row.label}</span>
                <span className="flex-shrink-0 font-bold tabular-nums text-ink">{row.value}</span>
              </div>
            ))}
          </div>

          <div className="mt-2 flex items-center justify-between gap-3 rounded-lg bg-primary-50 px-3 py-2.5 ring-1 ring-primary-100">
            <span className="text-[13px] font-extrabold text-ink">Total fare</span>
            <span className="text-base font-extrabold tabular-nums text-primary-700">
              {INR(cat.total)}
            </span>
          </div>
          <div className="mt-1.5 text-[11px] text-ink-4">{cabUpfrontTaxNote(tax)}</div>

          {(extraKmRate > 0 || extraHourRate > 0) && (
            <div className="mt-4 rounded-lg border border-ink-8 bg-ink-9/50 p-3">
              <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-ink-3">
                <Info className="h-3.5 w-3.5" /> Additional usage rates
              </div>
              <div className="mt-1.5 space-y-1 text-xs text-ink-3">
                {extraKmRate > 0 && (
                  <div className="flex justify-between gap-3">
                    <span>Extra km post {coveredKm} km</span>
                    <span className="font-semibold tabular-nums text-ink">{INR(extraKmRate)}/km</span>
                  </div>
                )}
                {extraHourRate > 0 && (
                  <div className="flex justify-between gap-3">
                    <span>Extra hour post {coveredHours}h</span>
                    <span className="font-semibold tabular-nums text-ink">{INR(extraHourRate)}/hr</span>
                  </div>
                )}
              </div>
            </div>
          )}

          <p className="mt-3 text-[11px] leading-relaxed text-ink-4">
            <Info className="-mt-0.5 mr-1 inline h-3 w-3" />
            {tollsIncluded
              ? "Tolls and parking are included in this fare."
              : "Tolls, parking and interstate taxes are extra as applicable."}
          </p>
        </div>

        {/* ── Right: the price you pay ───────────────────────────── */}
        {/* Phones get the price and the button side by side in one bar, so the
            fare is not a second full-width block; `lg` restores the column. */}
        <div className="flex flex-col justify-between gap-3 border-t border-white/10 bg-ink p-4 text-white lg:border-t-0 lg:p-6">
          <div className="flex items-center justify-between gap-3 lg:flex-col lg:items-stretch">
            <div className="min-w-0">
              {isBest && (
                <div className="mb-1 inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-300 to-amber-400 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-ink lg:mx-auto lg:px-3 lg:py-1 lg:text-[10px]">
                  ★ Best price
                </div>
              )}
              <div className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/60 lg:text-center lg:text-[10px]">
                Final price
              </div>
              <div className="mt-0.5 text-2xl font-extrabold tabular-nums lg:mt-1 lg:text-center lg:text-3xl">
                {INR(cat.total)}
              </div>
              <div className="mt-0.5 text-[10px] text-white/60 lg:text-center lg:text-[11px]">
                {tax.gstEnabled ? "Includes GST & driver allowance" : "Includes driver allowance"}
              </div>
            </div>

            <div className="flex w-[52%] shrink-0 flex-col lg:mt-4 lg:w-full">
              {/* Nothing is collected on the website unless the platform takes
                  an advance. With advance off, booking is a request only — the
                  desk confirms the cab and collects payment afterwards — so
                  the card must not offer (or even mention) a payment now. */}
              {advanceAmount > 0 && (
                <button
                  type="button"
                  onClick={onBook}
                  className="mb-2 w-full rounded-xl bg-white px-3 py-2.5 text-left transition-transform hover:-translate-y-0.5"
                >
                  <span className="block text-[12px] font-extrabold text-ink lg:text-[13px]">
                    Pay advance: {INR(advanceAmount)}
                  </span>
                  <span className="hidden text-[10px] font-medium text-ink-4 sm:block">
                    {Math.round(payment.advancePercent)}% now · Rest at pickup
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={onBook}
                className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left shadow-wt-accent transition-transform hover:-translate-y-0.5"
                style={{ background: "linear-gradient(135deg,#F5821F,#EE6A16)" }}
              >
                <span className="min-w-0">
                  <span className="block truncate text-[12px] font-extrabold text-white lg:text-[13px]">
                    {advanceAmount > 0 ? `Pay full: ${INR(cat.total)}` : "Book this cab"}
                  </span>
                  <span className="hidden text-[10px] font-medium text-white/85 sm:block">
                    {advanceAmount > 0 ? "Instant confirmation" : "Choose this cab for your trip"}
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 flex-shrink-0 text-white" />
              </button>
            </div>
          </div>

          <div className="mt-auto hidden grid-cols-3 gap-1 border-t border-white/10 pt-3 text-center lg:grid">
            <div className="flex flex-col items-center gap-1">
              <ShieldCheck className="h-4 w-4 text-emerald-300" />
              <span className="text-[9px] font-bold uppercase leading-tight tracking-wide text-white/70">
                Free cancellation
              </span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <CheckCircle2 className="h-4 w-4 text-sky-300" />
              <span className="text-[9px] font-bold uppercase leading-tight tracking-wide text-white/70">
                No hidden charges
              </span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <Headphones className="h-4 w-4 text-white/70" />
              <span className="text-[9px] font-bold uppercase leading-tight tracking-wide text-white/70">
                24x7 support
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CabResultsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-white" />}>
      <ResultsContent />
    </Suspense>
  );
}
