"use client";

/**
 * CabSearchForm — the platform's cab search, shared by the homepage hero,
 * /cabs and every landing page that sells a cab.
 *
 * Layout follows the reference design: one radio row of trip products, then
 * only the fields that product actually needs, then the orange search button.
 * Six products, mapped onto the trip types the backend prices:
 *
 *   Local Trip      → LOCAL        city + duration package + date/time
 *   One Way         → OUTSTATION   from + pickup address + drop + date/time
 *   Round Trip      → ROUND_TRIP   from + destination + pickup + return times
 *   Taxi Packages   → DAILY        city + duration package + date/time
 *   Airport Transfer→ AIRPORT      transfer direction, city, airport, address
 *   Multi Way       → OUTSTATION   start/end times + an ordered stop list
 *
 * Everything the customer enters travels in the URL to /cabs/results, and the
 * results page re-uses the same names when it creates the booking, so the
 * stops, return time and transfer direction are saved rather than dropped.
 */

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  MapPin, Navigation, ChevronDown, Calendar, Clock,
  Users, ArrowRight, Plane, Car, Plus, X, Search,
} from "lucide-react";
import { cabService, type PublicCity, type PublicTripType } from "@/services/cabService";
import UseMyLocationOption from "@/components/forms/UseMyLocationButton";
import NotServedHint from "@/components/forms/NotServedHint";
import { outOfServiceArea } from "@/lib/serviceArea";
import { carryOfferContext } from "@/lib/offerParams";
import { maybeRecordPlaceIntent } from "@/lib/placeIntent";
import { citySlug, findCityBySlug } from "@/lib/citySlug";

// ── Types ─────────────────────────────────────────────────────────────────────
interface PlaceSuggestion {
  place_id: string;
  description: string;
}

interface LocationValue {
  label: string;
  place_id?: string;
  lat?: number;
  lng?: number;
  city_id?: number;
  city_name?: string;
}

/** A product as the customer sees it, and the backend trip type behind it. */
interface ProductTab {
  key: ProductKey;
  label: string;
  /** Any enabled trip type here makes the product bookable. */
  codes: string[];
  /** Trip type sent to the backend. */
  tripType: string;
}

type ProductKey = "LOCAL" | "ONE_WAY" | "ROUND_TRIP" | "PACKAGES" | "AIRPORT" | "MULTI_WAY";

const PRODUCTS: ProductTab[] = [
  { key: "LOCAL", label: "Local Trip", codes: ["LOCAL"], tripType: "LOCAL" },
  { key: "ONE_WAY", label: "One Way", codes: ["OUTSTATION", "ONE_WAY"], tripType: "OUTSTATION" },
  { key: "ROUND_TRIP", label: "Round Trip", codes: ["ROUND_TRIP"], tripType: "ROUND_TRIP" },
  { key: "PACKAGES", label: "Taxi Packages", codes: ["DAILY"], tripType: "DAILY" },
  { key: "AIRPORT", label: "Airport Transfer", codes: ["AIRPORT"], tripType: "AIRPORT" },
  { key: "MULTI_WAY", label: "Multi Way", codes: ["OUTSTATION", "ONE_WAY"], tripType: "OUTSTATION" },
];

/**
 * Duration packages sold for a local hire. The kilometres are what the fare
 * is measured against, so the option the customer picks is the allowance the
 * results page prices — not a label that the rest of the flow ignores.
 */
const DURATIONS = [
  { key: "8x80", label: "8 Hours 80 Kms", hours: 8, km: 80 },
  { key: "12x120", label: "12 Hours 120 Kms", hours: 12, km: 120 },
  { key: "24x250", label: "24 Hours 250 Kms", hours: 24, km: 250 },
];

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

/** Time options every date filter offers: 15-minute steps, 24 hours. */
const TIME_OPTIONS: { value: string; label: string }[] = Array.from({ length: 96 }, (_, i) => {
  const h = Math.floor(i / 4);
  const m = (i % 4) * 15;
  const value = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  const ampm = h === 0 ? "12" : h < 12 ? String(h) : h === 12 ? "12" : String(h - 12);
  return { value, label: `${ampm}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}` };
});

function fetchGoogleMapsKey(): Promise<string | null> {
  const envKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
  try {
    return cabService.getGoogleMapsKey().then(d => d?.api_key || envKey || null).catch(() => envKey || null);
  } catch {
    return Promise.resolve(envKey || null);
  }
}

/** Haversine straight-line distance (km) between two points. */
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

async function resolveDistanceKm(plat: number, plng: number, dlat: number, dlng: number): Promise<number> {
  try {
    const svc = new google.maps.DistanceMatrixService();
    const res = await new Promise<google.maps.DistanceMatrixResponse>((resolve, reject) => {
      svc.getDistanceMatrix(
        {
          origins: [{ lat: plat, lng: plng }],
          destinations: [{ lat: dlat, lng: dlng }],
          travelMode: google.maps.TravelMode.DRIVING,
          unitSystem: google.maps.UnitSystem.METRIC,
        },
        (r, status) => (status === google.maps.DistanceMatrixStatus.OK && r ? resolve(r) : reject(new Error(status))),
      );
    });
    const km = res.rows?.[0]?.elements?.[0]?.distance?.value;
    if (typeof km === "number" && km > 0) return Math.round((km / 1000) * 10) / 10;
  } catch {
    // fall through to haversine
  }
  return Math.round(haversineKm(plat, plng, dlat, dlng) * 1.25 * 10) / 10;
}

// ── Field shell ──────────────────────────────────────────────────────────────
// Module scope on purpose: a component created inside the render body would
// remount its subtree on every keystroke and wipe the location input.
function Field({
  label, children, error, className = "", disabled = false,
}: {
  label: string; children: React.ReactNode; error?: string; className?: string; disabled?: boolean;
}) {
  return (
    <div className={`${className} flex flex-col`}>
      <span className="mb-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.06em] text-ink-2">
        {label}
      </span>
      <div
        className={`h-11 px-3 flex items-center rounded-lg border transition-all
          ${disabled ? "bg-ink-9 border-ink-8" : "bg-white hover:border-primary-300"}
          ${error ? "border-red-300 bg-red-50" : "border-ink-7"}`}
      >
        {children}
      </div>
      {error && <p className="mt-1 px-1 text-[11px] text-red-500">{error}</p>}
    </div>
  );
}

function DateInput({
  value, onChange, placeholder = "Select Date", min,
}: {
  value: string; onChange: (v: string) => void; placeholder?: string; min?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);

  // A native date input only opens its calendar from the little calendar icon,
  // so a click anywhere on the field focuses it and nothing appears. Ask for
  // the picker explicitly instead; the input stays inside this relative box so
  // it cannot stretch over the neighbouring fields and swallow their clicks.
  const openPicker = () => {
    const el = ref.current;
    if (!el) return;
    const picker = (el as HTMLInputElement & { showPicker?: () => void }).showPicker;
    if (typeof picker === "function") {
      try {
        picker.call(el);
        return;
      } catch {
        /* falls through to focus for browsers that refuse the call */
      }
    }
    el.focus();
    el.click();
  };

  return (
    <div className="relative flex w-full cursor-pointer items-center gap-2">
      <Calendar className="h-4 w-4 flex-shrink-0 text-[#F05A22]" />
      <span className={`flex-1 truncate text-[13.5px] font-medium ${value ? "text-ink" : "text-ink-4"}`}>
        {value ? formatDateLabel(value) : placeholder}
      </span>
      <ChevronDown className="h-3.5 w-3.5 flex-shrink-0 text-ink-4" />
      <input
        ref={ref}
        type="date"
        value={value}
        min={min}
        onChange={e => onChange(e.target.value)}
        onClick={openPicker}
        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPicker(); } }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        aria-label={placeholder}
      />
    </div>
  );
}

function TimeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative flex w-full items-center gap-2">
      <Clock className="h-4 w-4 flex-shrink-0 text-[#F05A22]" />
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className="w-full cursor-pointer appearance-none bg-transparent text-[13.5px] font-medium text-ink focus:outline-none"
        aria-label="Pickup time"
      >
        <option value="">Select Time</option>
        {TIME_OPTIONS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
      </select>
      <ChevronDown className="pointer-events-none h-3.5 w-3.5 flex-shrink-0 text-ink-4" />
    </div>
  );
}

function formatDateLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

// ── Location input (Google Places, or the city list when Maps is off) ─────────
function LocationInput({
  value, onChange, placeholder, icon: Icon, cities, useCityMode, selectedCity, compact = false,
}: {
  value: LocationValue;
  onChange: (v: LocationValue) => void;
  placeholder: string;
  icon: typeof MapPin;
  cities: PublicCity[];
  useCityMode: boolean;
  selectedCity?: PublicCity | null;
  compact?: boolean;
}) {
  const [query, setQuery] = useState(value.label);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();
  const reqId = useRef(0);
  const ref = useRef<HTMLDivElement>(null);
  const autocompleteService = useRef<google.maps.places.AutocompleteService | null>(null);
  const geocoder = useRef<google.maps.Geocoder | null>(null);
  const sessionToken = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const [dropdownRect, setDropdownRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const [outOfArea, setOutOfArea] = useState<string | null>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (target && (target as Element).closest?.("[data-portal-dropdown]")) return;
      if (ref.current && !ref.current.contains(target)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  useEffect(() => {
    if (useCityMode) return;
    if (typeof window !== "undefined" && (window as any).google?.maps?.places) {
      autocompleteService.current = new google.maps.places.AutocompleteService();
      geocoder.current = new google.maps.Geocoder();
    }
  }, [useCityMode]);

  // The parent pushes a resolved label back after geocoding; keep in step.
  useEffect(() => setQuery(value.label), [value.label]);

  useEffect(() => {
    if (!open || !ref.current) return;
    const updateRect = () => {
      const r = ref.current?.getBoundingClientRect();
      if (r) setDropdownRect({ top: r.bottom + 8, left: r.left, width: r.width });
    };
    updateRect();
    window.addEventListener("scroll", updateRect, true);
    window.addEventListener("resize", updateRect);
    return () => {
      window.removeEventListener("scroll", updateRect, true);
      window.removeEventListener("resize", updateRect);
    };
  }, [open]);

  const fetchSuggestions = useCallback((q: string) => {
    if (!q || useCityMode || !autocompleteService.current) return;
    const myId = ++reqId.current;
    setLoading(true);
    if (!sessionToken.current) {
      sessionToken.current = new google.maps.places.AutocompleteSessionToken();
    }
    const bias = (() => {
      const c = selectedCity;
      if (!c || c.latitude == null || c.longitude == null) return null;
      return { location: new google.maps.LatLng(c.latitude, c.longitude), radius: 25000, strictBounds: true };
    })();
    autocompleteService.current.getPlacePredictions(
      {
        input: q,
        sessionToken: sessionToken.current,
        componentRestrictions: { country: "IN" },
        ...(bias ?? {}),
      },
      (preds, status) => {
        if (myId !== reqId.current) return;
        setLoading(false);
        if (status === google.maps.places.PlacesServiceStatus.OK && preds) {
          setSuggestions(preds.map(p => ({ place_id: p.place_id, description: p.description })));
          setOpen(true);
        } else {
          setSuggestions([]);
          setOpen(false);
        }
      },
    );
  }, [useCityMode, selectedCity]);

  const handleInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const q = e.target.value;
    setQuery(q);
    onChange({ label: q });
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchSuggestions(q), 250);
  };

  const selectSuggestion = async (s: PlaceSuggestion) => {
    onChange({ label: s.description, place_id: s.place_id });
    setQuery(s.description);
    setOpen(false);
    setSuggestions([]);
    if (!geocoder.current) return;
    geocoder.current.geocode({ placeId: s.place_id }, async (results, status) => {
      if (status === "OK" && results?.[0]) {
        const loc = results[0].geometry.location;
        const lat = loc.lat(), lng = loc.lng();
        void maybeRecordPlaceIntent(results[0].types, lat, lng);
        try {
          const city = await cabService.matchNearestCity(lat, lng);
          if (outOfServiceArea(city, lat, lng)) {
            setOutOfArea(s.description.split(",")[0]);
            onChange({ label: s.description, place_id: s.place_id, lat, lng });
          } else {
            setOutOfArea(null);
            onChange({
              label: s.description, place_id: s.place_id, lat, lng,
              city_id: city?.id, city_name: city?.name,
            });
          }
        } catch {
          onChange({ label: s.description, place_id: s.place_id, lat, lng });
        }
      }
      sessionToken.current = null;
    });
  };

  if (useCityMode) {
    const filtered = cities.filter(c => c.name.toLowerCase().includes(query.toLowerCase()));
    return (
      <div ref={ref} className="relative w-full">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 flex-shrink-0 text-[#F05A22]" />
          <input
            type="text"
            placeholder={placeholder}
            value={query}
            onChange={e => { setQuery(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            className="w-full bg-transparent text-[13.5px] font-medium text-ink placeholder:text-ink-4 focus:outline-none"
          />
        </div>
        {open && filtered.length > 0 && (
          <div className="absolute left-0 top-full z-[200] mt-2 max-h-60 w-64 overflow-y-auto rounded-xl border border-ink-7 bg-white shadow-[0_8px_32px_rgba(11,27,59,0.15)]">
            {filtered.map(c => (
              <button
                key={c.id} type="button"
                onClick={() => { setQuery(c.name); onChange({ label: c.name, city_id: c.id }); setOpen(false); }}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-ink-2 hover:bg-primary-50 hover:text-primary-700"
              >
                <MapPin className="h-3.5 w-3.5 flex-shrink-0 text-ink-4" />
                <span>
                  <span className="block font-medium">{c.name}</span>
                  {c.state_name && <span className="block text-xs text-ink-4">{c.state_name}</span>}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={ref} className="relative w-full">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 flex-shrink-0 text-[#F05A22]" />
        <input
          type="text"
          placeholder={placeholder}
          value={query}
          onChange={handleInput}
          onFocus={() => suggestions.length > 0 && setOpen(true)}
          className="w-full bg-transparent text-[13.5px] font-medium text-ink placeholder:text-ink-4 focus:outline-none"
        />
        {loading && (
          <div className="h-3.5 w-3.5 flex-shrink-0 animate-spin rounded-full border-2 border-[#F05A22]/30 border-t-[#F05A22]" />
        )}
      </div>
      {outOfArea && <NotServedHint area={outOfArea} className="mt-1" />}
      {open && suggestions.length > 0 && dropdownRect && typeof document !== "undefined" &&
        createPortal(
          <div
            data-portal-dropdown
            style={{
              position: "fixed", top: dropdownRect.top, left: dropdownRect.left,
              width: Math.max(dropdownRect.width, 320), zIndex: 1000,
            }}
            className="max-h-72 overflow-y-auto rounded-xl border border-ink-7 bg-white shadow-[0_8px_32px_rgba(11,27,59,0.15)]"
          >
            {suggestions.map(s => (
              <button
                key={s.place_id} type="button"
                onClick={() => selectSuggestion(s)}
                className="flex w-full items-start gap-3 border-b border-ink-8 px-4 py-3 text-left text-sm text-ink-2 last:border-0 hover:bg-primary-50 hover:text-primary-700"
              >
                <MapPin className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-[#F05A22]" />
                <span className="line-clamp-2">{s.description}</span>
              </button>
            ))}
          </div>,
          document.body,
        )}
      {compact && null}
    </div>
  );
}

// ── City select (the "From city" control) ────────────────────────────────────
function CitySelect({
  cities, value, onChange,
}: {
  cities: PublicCity[]; value: PublicCity | null; onChange: (c: PublicCity) => void;
}) {
  const [open, setOpen] = useState(false);
  const [rect, setRect] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (t && (t as Element).closest?.("[data-portal-dropdown]")) return;
      if (!ref.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    const r = ref.current?.getBoundingClientRect();
    if (r) setRect({ top: r.bottom + 6, left: r.left });
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div ref={ref} className="relative w-full">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex w-full items-center gap-2 text-[13.5px] font-medium text-ink"
      >
        <MapPin className="h-4 w-4 flex-shrink-0 text-[#F05A22]" />
        <span className="flex-1 truncate text-left">{value?.name ?? "Select city"}</span>
        <ChevronDown className="h-3.5 w-3.5 flex-shrink-0 text-ink-4" />
      </button>
      {open && rect && typeof document !== "undefined" && createPortal(
        <ul
          role="listbox" data-portal-dropdown
          style={{ position: "fixed", top: rect.top, left: rect.left, zIndex: 1000, maxHeight: 280, width: 256 }}
          className="overflow-y-auto rounded-xl border border-ink-7 bg-white shadow-[0_20px_60px_rgba(11,27,59,0.22)]"
        >
          <UseMyLocationOption onCity={c => { onChange(c); setOpen(false); }} onClose={() => setOpen(false)} />
          {cities.map(c => (
            <li key={c.id}>
              <button
                type="button" role="option" aria-selected={c.id === value?.id}
                onClick={() => { onChange(c); setOpen(false); }}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors ${
                  c.id === value?.id ? "bg-primary-50 text-primary-700" : "text-ink-2 hover:bg-primary-50 hover:text-primary-700"
                }`}
              >
                <MapPin className="h-3.5 w-3.5 flex-shrink-0 text-ink-4" />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{c.name}</span>
                  {c.state_name && <span className="block truncate text-xs text-ink-4">{c.state_name}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </div>
  );
}

// ── Radio pill row ───────────────────────────────────────────────────────────
function TripPill({
  active, label, onClick,
}: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-full py-1.5 text-[13px] font-semibold transition-colors ${
        active ? "text-[#F05A22]" : "text-ink-2 hover:text-[#F05A22]"
      }`}
    >
      <span
        className={`grid h-[15px] w-[15px] place-items-center rounded-full border-2 ${
          active ? "border-[#F05A22]" : "border-ink-6"
        }`}
      >
        {active && <span className="h-[7px] w-[7px] rounded-full bg-[#F05A22]" />}
      </span>
      {label}
    </button>
  );
}

// ── Main component ───────────────────────────────────────────────────────────
interface CabSearchFormProps {
  variant?: "hero" | "page";
  initialCities?: PublicCity[];
  initialTripTypes?: PublicTripType[];
  initialPickup?: {
    label: string;
    lat?: number | null;
    lng?: number | null;
    city_id?: number | null;
    city_name?: string | null;
  } | null;
  initialTripType?: string | null;
}

export default function CabSearchForm({
  variant = "page",
  initialCities = [],
  initialTripTypes = [],
  initialPickup = null,
  initialTripType = null,
}: CabSearchFormProps) {
  const router = useRouter();
  const [mapsKey, setMapsKey] = useState<string | null>(process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY ?? null);
  const [mapsReady, setMapsReady] = useState(false);
  const [cities, setCities] = useState<PublicCity[]>(initialCities);
  const [tripTypes, setTripTypes] = useState<PublicTripType[]>(initialTripTypes);
  const useCityMode = !mapsKey || !mapsReady;

  const deepLink = useMemo(() => {
    if (typeof window === "undefined") return { slug: null as string | null, id: null as number | null, trip: null as string | null };
    const sp = new URLSearchParams(window.location.search);
    const id = Number(sp.get("city_id") ?? "");
    return {
      slug: sp.get("city"),
      id: Number.isInteger(id) && id > 0 ? id : null,
      trip: sp.get("trip_type"),
    };
  }, []);

  // /public/cab/trip-types already returns only the products the admin has
  // switched on, so the set is simply every code it sent.
  const enabledCodes = useMemo(() => {
    const list = tripTypes.map(t => t.code);
    return list.length ? new Set(list) : null;
  }, [tripTypes]);

  const products = useMemo(
    () => PRODUCTS.filter(p => !enabledCodes || p.codes.some(c => enabledCodes.has(c))),
    [enabledCodes],
  );

  const [product, setProduct] = useState<ProductKey>(() => {
    const wanted = (deepLink.trip ?? initialTripType ?? "").toUpperCase();
    const match = PRODUCTS.find(p => p.codes.includes(wanted) || p.key === wanted);
    return match?.key ?? "LOCAL";
  });

  const [city, setCity] = useState<PublicCity | null>(() => {
    const linked = deepLink.slug
      ? findCityBySlug(initialCities, deepLink.slug)
      : deepLink.id
        ? initialCities.find(c => c.id === deepLink.id)
        : undefined;
    const prefilled = initialPickup?.city_id
      ? initialCities.find(c => c.id === initialPickup.city_id)
      : undefined;
    return prefilled ?? linked ?? initialCities.find(c => c.city_code === "BBS") ?? initialCities[0] ?? null;
  });

  const [pickupLoc, setPickupLoc] = useState<LocationValue>(
    initialPickup?.label
      ? {
          label: initialPickup.label,
          lat: initialPickup.lat ?? undefined,
          lng: initialPickup.lng ?? undefined,
          city_id: initialPickup.city_id ?? undefined,
          city_name: initialPickup.city_name ?? undefined,
        }
      : { label: "" },
  );
  const [dropLoc, setDropLoc] = useState<LocationValue>({ label: "" });
  const [airportLoc, setAirportLoc] = useState<LocationValue>({ label: "" });
  const [transfer, setTransfer] = useState<"PICK_UP" | "DROP_OFF">("PICK_UP");
  const [stops, setStops] = useState<LocationValue[]>([]);
  const [newStop, setNewStop] = useState("");
  const [durationKey, setDurationKey] = useState(DURATIONS[0].key);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [returnDate, setReturnDate] = useState("");
  const [returnTime, setReturnTime] = useState("");
  const [pax, setPax] = useState(2);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const todayISO = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, []);

  useEffect(() => {
    if (mapsKey) return;
    fetchGoogleMapsKey().then(k => { if (k) setMapsKey(k); });
  }, [mapsKey]);

  useEffect(() => {
    if (!mapsKey) return;
    if ((window as any).google?.maps?.places) { setMapsReady(true); return; }
    const existing = document.querySelector('script[src*="maps.googleapis.com"]');
    if (existing) {
      existing.addEventListener("load", () => setMapsReady(true));
      return;
    }
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${mapsKey}&libraries=places`;
    script.async = true;
    script.onload = () => setMapsReady(true);
    document.head.appendChild(script);
  }, [mapsKey]);

  useEffect(() => {
    if (cities.length > 0) return;
    cabService.getCities().then(setCities).catch(() => {});
  }, [cities.length]);

  useEffect(() => {
    if (city || cities.length === 0) return;
    const linked = deepLink.slug
      ? findCityBySlug(cities, deepLink.slug)
      : deepLink.id
        ? cities.find(c => c.id === deepLink.id)
        : undefined;
    const prefilled = initialPickup?.city_id ? cities.find(c => c.id === initialPickup.city_id) : undefined;
    setCity(prefilled ?? linked ?? cities.find(c => c.city_code === "BBS") ?? cities[0] ?? null);
  }, [cities, city, deepLink, initialPickup?.city_id]);

  useEffect(() => {
    cabService.getTripTypes().then(list => {
      setTripTypes(list);
      const enabled = list.map(t => t.code);
      setProduct(curr => {
        const tab = PRODUCTS.find(p => p.key === curr);
        return tab && tab.codes.some(c => enabled.includes(c)) ? curr : "LOCAL";
      });
    }).catch(() => {});
  }, []);

  // Changing product clears the fields that product does not use, so a
  // one-way's drop address can never be booked as part of a local hire.
  const selectProduct = (key: ProductKey) => {
    setProduct(key);
    setErrors({});
    if (key === "LOCAL" || key === "PACKAGES") setDropLoc({ label: "" });
    if (key !== "MULTI_WAY") setStops([]);
    if (key !== "AIRPORT") setAirportLoc({ label: "" });
    if (key !== "ROUND_TRIP") { setReturnDate(""); setReturnTime(""); }
  };

  const tripType = PRODUCTS.find(p => p.key === product)?.tripType ?? "LOCAL";
  const needsPickupAddress = product !== "LOCAL" && product !== "PACKAGES";
  const needsDrop = product === "ONE_WAY" || product === "ROUND_TRIP";

  const validate = () => {
    const e: Record<string, string> = {};
    if (!city) e.city = "Choose a city";
    if (!date) e.date = "Select pickup date";
    if (!time) e.time = "Select pickup time";
    // Multi way has only a starting city — every address it uses is a
    // destination — so it must not demand a pickup address it never asks for.
    if (needsPickupAddress && product !== "AIRPORT" && product !== "MULTI_WAY" && !pickupLoc.label.trim()) {
      e.pickup = "Enter pickup address";
    }
    if (needsDrop && !dropLoc.label.trim()) e.drop = "Enter drop-off address";
    if (product === "AIRPORT") {
      if (!airportLoc.label.trim()) e.airport = "Select the airport";
      if (!pickupLoc.label.trim()) e.pickup = "Enter the other address";
    }
    if (product === "MULTI_WAY" && stops.every(s => !s.label.trim())) {
      e.stops = "Add at least one destination";
    }
    if (product === "ROUND_TRIP") {
      if (!returnDate) e.returnDate = "Select return date";
      if (!returnTime) e.returnTime = "Select return time";
      if (returnDate && date && `${returnDate}T${returnTime}` <= `${date}T${time}`) {
        e.returnDate = "Return must be after pickup";
      }
    }
    if (product === "MULTI_WAY") {
      if (!returnDate) e.returnDate = "Select end date";
      if (!returnTime) e.returnTime = "Select end time";
      if (returnDate && date && `${returnDate}T${returnTime}` <= `${date}T${time}`) {
        e.returnDate = "End must be after start";
      }
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSearch = async () => {
    if (!validate()) return;

    // Airport transfer is one journey in two directions: "pick up" starts at
    // the airport, "drop off" ends there. The booking only stores pickup and
    // drop, so the direction is resolved here rather than stored as a flag.
    const airport = airportLoc.label.trim();
    const street = pickupLoc.label.trim();
    const origin = product === "AIRPORT" && transfer === "DROP_OFF" ? street : product === "AIRPORT" ? airport : pickupLoc.label.trim() || city?.name || "";

    // Multi way: the last destination is where the trip ends, so it is the
    // drop; everything before it is a stop. A booking is stored as one route
    // with stops, not a list of destinations with no end.
    const cleanStops = stops.map(s => s.label.trim()).filter(Boolean);
    const multiDrop = product === "MULTI_WAY" ? cleanStops[cleanStops.length - 1] ?? "" : "";
    const routeStops = product === "MULTI_WAY" ? cleanStops.slice(0, -1) : cleanStops;

    const target = product === "AIRPORT"
      ? (transfer === "DROP_OFF" ? airport : street)
      : product === "MULTI_WAY"
        ? multiDrop
        : dropLoc.label.trim();

    const params = new URLSearchParams({
      trip_type: tripType,
      pickup: origin,
      date,
      time,
      pax: String(pax),
    });
    if (target) params.set("drop", target);
    if (product === "AIRPORT") params.set("transfer", transfer);

    // Local / package hire: the duration the customer picked is the distance
    // the fare is measured on, so the results page prices that allowance.
    const duration = DURATIONS.find(d => d.key === durationKey) ?? DURATIONS[0];
    if (product === "LOCAL" || product === "PACKAGES") {
      params.set("pkg_hours", String(duration.hours));
      params.set("pkg_km", String(duration.km));
      params.set("distance_km", String(duration.km));
    }

    // The intermediate places travel as an ordered list; the results page
    // sends them to the quote and the booking, so they are priced and saved.
    if (product === "MULTI_WAY" && routeStops.length) {
      params.set("stops", routeStops.join("|"));
    }

    if (pickupLoc.lat && pickupLoc.lng) {
      params.set("plat", String(pickupLoc.lat));
      params.set("plng", String(pickupLoc.lng));
    }
    if (dropLoc.lat && dropLoc.lng) {
      params.set("dlat", String(dropLoc.lat));
      params.set("dlng", String(dropLoc.lng));
    }
    if (product === "ROUND_TRIP" || product === "MULTI_WAY") {
      params.set("return_date", returnDate);
      params.set("return_time", returnTime);
    }

    // Distance: measured when both ends are pinned, otherwise the product's
    // allowance. A round trip is driven twice, so the route doubles.
    const from = pickupLoc.lat && pickupLoc.lng ? pickupLoc : null;
    const to = dropLoc.lat && dropLoc.lng ? dropLoc : null;
    if (product !== "LOCAL" && product !== "PACKAGES") {
      let km: number | null = null;
      if (from && to) {
        km = await resolveDistanceKm(from.lat!, from.lng!, to.lat!, to.lng!);
      }
      if (km == null) {
        km = product === "ROUND_TRIP" ? 50 : product === "MULTI_WAY" ? 150 : 100;
      }
      params.set("distance_km", String(product === "ROUND_TRIP" ? km * 2 : km));
    }

    const cityId = pickupLoc.city_id ?? city?.id;
    const cityName = pickupLoc.city_name ?? city?.name;
    if (cityId) params.set("city_id", String(cityId));
    if (cityName) params.set("city", citySlug(cityName));

    carryOfferContext(params);
    router.push(`/cabs/results?${params.toString()}`);
  };

  const isHero = variant === "hero";

  return (
    <div className={isHero ? "" : "overflow-hidden rounded-3xl border border-ink-7 bg-white shadow-wt-lg"}>
      {/* Product row — the six products, radio-style as in the design. */}
      <div
        className={`flex flex-wrap items-center gap-x-6 gap-y-1.5 px-4 sm:px-5 ${
          isHero ? "border-b border-ink-8 pb-3" : "pt-4"
        }`}
        role="radiogroup"
        aria-label="Cab trip type"
      >
        {products.map(p => (
          <TripPill
            key={p.key}
            label={p.label}
            active={product === p.key}
            onClick={() => selectProduct(p.key)}
          />
        ))}
        {products.length === 0 && (
          <span className="py-2 text-xs italic text-ink-4">Loading trip types…</span>
        )}
      </div>

      <div className="border-b border-ink-8" />

      <div className="p-4 sm:p-5">
        {/* ── Local trip / Taxi packages ─────────────────────────────── */}
        {(product === "LOCAL" || product === "PACKAGES") && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
            <Field label={product === "PACKAGES" ? "Pickup City" : "Pickup City / Town *"} error={errors.city} className="lg:col-span-3">
              <CitySelect cities={cities} value={city} onChange={setCity} />
            </Field>
            <Field label="Duration *" className="lg:col-span-3">
              <div className="flex w-full items-center gap-2">
                <Clock className="h-4 w-4 flex-shrink-0 text-[#F05A22]" />
                <select
                  value={durationKey}
                  onChange={e => setDurationKey(e.target.value)}
                  className="w-full cursor-pointer appearance-none bg-transparent text-[13.5px] font-medium text-ink focus:outline-none"
                >
                  {DURATIONS.map(d => <option key={d.key} value={d.key}>{d.label}</option>)}
                </select>
                <ChevronDown className="h-3.5 w-3.5 flex-shrink-0 text-ink-4" />
              </div>
            </Field>
            <Field label="Pickup Date *" error={errors.date} className="lg:col-span-3">
              <DateInput value={date} onChange={setDate} min={todayISO} />
            </Field>
            <Field label="Pickup Time *" error={errors.time} className="lg:col-span-2">
              <TimeInput value={time} onChange={setTime} />
            </Field>
            <div className="flex items-end lg:col-span-1">
              <SearchButton onClick={handleSearch} compact />
            </div>
          </div>
        )}

        {/* ── One way ────────────────────────────────────────────────── */}
        {product === "ONE_WAY" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
            <Field label="From City *" error={errors.city} className="lg:col-span-3">
              <CitySelect cities={cities} value={city} onChange={setCity} />
            </Field>
            <Field label="Pickup Address *" error={errors.pickup} className="lg:col-span-4">
              <LocationInput
                value={pickupLoc}
                onChange={v => { setPickupLoc(v); setErrors(e => ({ ...e, pickup: "" })); }}
                placeholder="Hotel, area, landmark…"
                icon={MapPin}
                cities={cities}
                useCityMode={useCityMode}
                selectedCity={city}
              />
            </Field>
            <Field label="Drop-off Address *" error={errors.drop} className="lg:col-span-4">
              <LocationInput
                value={dropLoc}
                onChange={v => { setDropLoc(v); setErrors(e => ({ ...e, drop: "" })); }}
                placeholder="Destination address…"
                icon={Navigation}
                cities={cities}
                useCityMode={useCityMode}
                selectedCity={city}
              />
            </Field>
            <Field label="Pickup Date *" error={errors.date} className="lg:col-span-3">
              <DateInput value={date} onChange={setDate} min={todayISO} />
            </Field>
            <Field label="Pickup Time *" error={errors.time} className="lg:col-span-3">
              <TimeInput value={time} onChange={setTime} />
            </Field>
            <div className="flex items-end lg:col-span-2">
              <SearchButton onClick={handleSearch} />
            </div>
          </div>
        )}

        {/* ── Round trip ─────────────────────────────────────────────── */}
        {product === "ROUND_TRIP" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
            <Field label="From City *" error={errors.city} className="lg:col-span-3">
              <CitySelect cities={cities} value={city} onChange={setCity} />
            </Field>
            <Field label="Destination *" error={errors.drop} className="lg:col-span-3">
              <LocationInput
                value={dropLoc}
                onChange={v => { setDropLoc(v); setErrors(e => ({ ...e, drop: "" })); }}
                placeholder="Going to…"
                icon={Navigation}
                cities={cities}
                useCityMode={useCityMode}
                selectedCity={city}
              />
            </Field>
            <Field label="Pickup Date *" error={errors.date} className="lg:col-span-2">
              <DateInput value={date} onChange={setDate} min={todayISO} />
            </Field>
            <Field label="Pickup Time *" error={errors.time} className="lg:col-span-2">
              <TimeInput value={time} onChange={setTime} />
            </Field>
            <Field label="Return Date *" error={errors.returnDate} className="lg:col-span-2">
              <DateInput value={returnDate} onChange={setReturnDate} min={date || todayISO} placeholder="Return Date" />
            </Field>
            <Field label="Return Time *" error={errors.returnTime} className="lg:col-span-2">
              <TimeInput value={returnTime} onChange={setReturnTime} />
            </Field>
            <Field label="Pickup Address" className="lg:col-span-6">
              <LocationInput
                value={pickupLoc}
                onChange={setPickupLoc}
                placeholder="Hotel, area, landmark (optional)"
                icon={MapPin}
                cities={cities}
                useCityMode={useCityMode}
                selectedCity={city}
              />
            </Field>
            <div className="flex items-end lg:col-span-4">
              <SearchButton onClick={handleSearch} />
            </div>
          </div>
        )}

        {/* ── Airport transfer ───────────────────────────────────────── */}
        {product === "AIRPORT" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
            <Field label="Transfer Type *" className="lg:col-span-3">
              <div className="flex w-full items-center gap-1.5">
                {([
                  { key: "PICK_UP" as const, label: "Pick Up" },
                  { key: "DROP_OFF" as const, label: "Drop Off" },
                ]).map(t => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTransfer(t.key)}
                    className={`inline-flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-[12px] font-semibold transition-colors ${
                      transfer === t.key
                        ? "bg-[#FFF1E8] text-[#E04A12] ring-1 ring-[#F05A22]/40"
                        : "text-ink-3 hover:text-[#F05A22]"
                    }`}
                  >
                    <Plane className="h-3.5 w-3.5" />
                    {t.label}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Select City *" error={errors.city} className="lg:col-span-3">
              <CitySelect cities={cities} value={city} onChange={setCity} />
            </Field>
            <Field label={transfer === "PICK_UP" ? "Airport (Pickup) *" : "Airport (Drop-off) *"} error={errors.airport} className="lg:col-span-3">
              <LocationInput
                value={airportLoc}
                onChange={v => { setAirportLoc(v); setErrors(e => ({ ...e, airport: "" })); }}
                placeholder="e.g. Biju Patnaik International Airport"
                icon={Plane}
                cities={cities}
                useCityMode={useCityMode}
                selectedCity={city}
              />
            </Field>
            <Field label="Transfer Date *" error={errors.date} className="lg:col-span-3">
              <DateInput value={date} onChange={setDate} min={todayISO} />
            </Field>
            <Field label={transfer === "PICK_UP" ? "Drop-off Address *" : "Pickup Address *"} error={errors.pickup} className="lg:col-span-5">
              <LocationInput
                value={pickupLoc}
                onChange={v => { setPickupLoc(v); setErrors(e => ({ ...e, pickup: "" })); }}
                placeholder="Enter full address…"
                icon={transfer === "PICK_UP" ? Navigation : MapPin}
                cities={cities}
                useCityMode={useCityMode}
                selectedCity={city}
              />
            </Field>
            <Field label="Transfer Time *" error={errors.time} className="lg:col-span-3">
              <TimeInput value={time} onChange={setTime} />
            </Field>
            <div className="flex items-end lg:col-span-4">
              <SearchButton onClick={handleSearch} />
            </div>
          </div>
        )}

        {/* ── Multi way ──────────────────────────────────────────────── */}
        {product === "MULTI_WAY" && (
          <div className="grid grid-cols-1 gap-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
              <Field label="Starting City *" error={errors.city} className="lg:col-span-2">
                <CitySelect cities={cities} value={city} onChange={setCity} />
              </Field>
              <Field label="Start Date *" error={errors.date} className="lg:col-span-2">
                <DateInput value={date} onChange={setDate} min={todayISO} placeholder="Start Date" />
              </Field>
              <Field label="Start Time *" error={errors.time} className="lg:col-span-2">
                <TimeInput value={time} onChange={setTime} />
              </Field>
              <Field label="End Date *" error={errors.returnDate} className="lg:col-span-2">
                <DateInput value={returnDate} onChange={setReturnDate} min={date || todayISO} placeholder="End Date" />
              </Field>
              <Field label="End Time *" error={errors.returnTime} className="lg:col-span-2">
                <TimeInput value={returnTime} onChange={setReturnTime} />
              </Field>
              <Field label="Passengers" className="lg:col-span-2">
                <div className="flex w-full items-center gap-2">
                  <Users className="h-4 w-4 flex-shrink-0 text-[#F05A22]" />
                  <select
                    value={pax}
                    onChange={e => setPax(Number(e.target.value))}
                    className="w-full cursor-pointer appearance-none bg-transparent text-[13.5px] font-medium text-ink focus:outline-none"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map(n => <option key={n} value={n}>{n} Pax</option>)}
                  </select>
                  <ChevronDown className="h-3.5 w-3.5 flex-shrink-0 text-ink-4" />
                </div>
              </Field>
            </div>

            <div>
              <span className="mb-1.5 block text-[10.5px] font-extrabold uppercase tracking-[0.06em] text-ink-2">
                Add Destinations
              </span>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {stops.map((s, i) => (
                  <div key={i} className="flex items-end gap-2">
                    <span className="mb-3 grid h-6 w-6 flex-shrink-0 place-items-center rounded-full bg-ink-9 text-[11px] font-bold text-ink-3">
                      {i + 1}
                    </span>
                    <Field label={`Destination ${i + 1}`} className="flex-1">
                      <LocationInput
                        value={s}
                        onChange={v => setStops(prev => prev.map((x, j) => (j === i ? v : x)))}
                        placeholder={i === 0 ? "First destination…" : `Stop ${i + 1}…`}
                        icon={Navigation}
                        cities={cities}
                        useCityMode={useCityMode}
                        selectedCity={city}
                      />
                    </Field>
                    <button
                      type="button"
                      onClick={() => setStops(prev => prev.filter((_, j) => j !== i))}
                      aria-label={`Remove destination ${i + 1}`}
                      className="mb-3 grid h-6 w-6 place-items-center rounded-full text-ink-4 hover:bg-ink-9 hover:text-red-500"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              {errors.stops && <p className="mt-1 text-[11px] text-red-500">{errors.stops}</p>}

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setStops(prev => [...prev, { label: "" }])}
                  className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-primary-600 hover:text-primary-700"
                  disabled={stops.length >= 5}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Stop
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const typed = newStop.trim();
                    if (typed && stops.length) {
                      setStops(prev => prev.map((s, i) => (i === prev.length - 1 ? { ...s, label: typed } : s)));
                      setNewStop("");
                    }
                    await handleSearch();
                  }}
                  className="inline-flex h-11 items-center gap-2 rounded-lg px-6 text-[13.5px] font-bold text-white shadow-[0_4px_18px_rgba(240,90,34,0.35)] transition-all hover:-translate-y-0.5"
                  style={{ background: "linear-gradient(135deg,#F5821F,#EE6A16)" }}
                >
                  <Search className="h-4 w-4" /> Search Cabs
                </button>
              </div>
              {stops.length === 0 && (
                <p className="mt-1 text-[11.5px] text-ink-4">
                  Add the places the car should visit, in order. Each one adds its own kilometres.
                </p>
              )}
            </div>
          </div>
        )}

        {useCityMode && mapsKey && (
          <p className="mt-2 text-[11.5px] text-ink-4">
            📍 Showing the city list — add a Google Maps API key for full address search.
          </p>
        )}
      </div>
    </div>
  );
}

function SearchButton({ onClick, compact = false }: { onClick: () => void; compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-11 items-center justify-center gap-2 rounded-lg px-6 text-[13.5px] font-bold text-white shadow-[0_4px_18px_rgba(240,90,34,0.35)] transition-all hover:-translate-y-0.5 ${
        compact ? "w-full px-4" : "w-full"
      }`}
      style={{ background: "linear-gradient(135deg,#F5821F,#EE6A16)" }}
    >
      <Search className="h-4 w-4" />
      {compact ? "" : "Search Cabs"}
    </button>
  );
}
