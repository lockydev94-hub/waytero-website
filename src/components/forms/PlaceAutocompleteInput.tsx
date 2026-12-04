"use client";

/**
 * PlaceAutocompleteInput — a plain text input that recommends real places
 * while the customer types (pickup / drop editors on the results page).
 *
 * Google Places predictions are biased to the trip's city so "Bhuba" suggests
 * Bhubaneswar places rather than matches anywhere in India. When the Maps key
 * or the Places library is unavailable, it falls back to the served-cities
 * list so the field still recommends something truthful.
 *
 * The value stays free text (the server geocodes saved names), so a customer
 * can type a place the suggestions don't know about.
 */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MapPin, Loader2 } from "lucide-react";
import { cabService } from "@/services/cabService";

const MAPS_CALLBACK = "__wayteroPlacesReady";

let mapsKeyPromise: Promise<string | null> | null = null;

/** Resolve the admin-configured Maps key once per session. */
function getMapsKey(): Promise<string | null> {
  const envKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
  if (envKey) return Promise.resolve(envKey);
  if (!mapsKeyPromise) {
    mapsKeyPromise = cabService
      .getGoogleMapsKey()
      .then((data) => data?.api_key || null)
      .catch(() => null);
  }
  return mapsKeyPromise;
}

/** Load the Maps JS API (places library) once; resolves true when ready. */
function loadMapsPlaces(key: string): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  const w = window as unknown as {
    google?: { maps?: { places?: unknown } };
    [MAPS_CALLBACK]?: () => void;
  };
  if (w.google?.maps?.places) return Promise.resolve(true);
  if (w[MAPS_CALLBACK]) {
    // Another field is already loading the script — wait for its callback.
    return new Promise<boolean>((resolve) => {
      const started = Date.now();
      const poll = () => {
        if (w.google?.maps?.places) return resolve(true);
        if (Date.now() - started > 10000) return resolve(false);
        setTimeout(poll, 150);
      };
      poll();
    });
  }
  return new Promise<boolean>((resolve) => {
    w[MAPS_CALLBACK] = () => resolve(!!w.google?.maps?.places);
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      key,
    )}&libraries=places&callback=${MAPS_CALLBACK}`;
    script.async = true;
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

interface PlaceAutocompleteInputProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  /** City centre used to bias predictions (and to prefer its own places). */
  bias?: { lat?: number | null; lng?: number | null } | null;
  /** Suggestions shown while Maps is unavailable or the query is short. */
  fallbackOptions?: string[];
  /** Enter pressed without a highlighted suggestion — free-text callers use it. */
  onEnterWithoutSuggestion?: () => void;
}

export default function PlaceAutocompleteInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className,
  bias,
  fallbackOptions = [],
  onEnterWithoutSuggestion,
}: PlaceAutocompleteInputProps) {
  const [query, setQuery] = useState(value);
  const [items, setItems] = useState<{ id: string; label: string }[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [rect, setRect] = useState<{ top: number; left: number; width: number } | null>(null);

  const listboxId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  const reqId = useRef(0);
  const serviceRef = useRef<google.maps.places.AutocompleteService | null>(null);
  const readyRef = useRef(false);

  useEffect(() => setQuery(value), [value]);

  // Load Places lazily — only when a field is actually used.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const key = await getMapsKey();
      if (!key || cancelled) return;
      const ready = await loadMapsPlaces(key);
      if (!ready || cancelled) return;
      readyRef.current = true;
      serviceRef.current = new google.maps.places.AutocompleteService();
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep the portaled dropdown anchored to the input.
  useEffect(() => {
    if (!open || !wrapRef.current) return;
    const updateRect = () => {
      const r = wrapRef.current?.getBoundingClientRect();
      if (r) setRect({ top: r.bottom + 6, left: r.left, width: r.width });
    };
    updateRect();
    window.addEventListener("scroll", updateRect, true);
    window.addEventListener("resize", updateRect);
    return () => {
      window.removeEventListener("scroll", updateRect, true);
      window.removeEventListener("resize", updateRect);
    };
  }, [open]);

  // Close on outside click; the portaled list lives on document.body.
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.("[data-place-dropdown]")) return;
      if (wrapRef.current && !wrapRef.current.contains(target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const localMatches = useCallback(
    (q: string) =>
      fallbackOptions
        .filter((option) => option.toLowerCase().includes(q.toLowerCase()))
        .slice(0, 6)
        .map((option) => ({ id: option, label: option })),
    [fallbackOptions],
  );

  const fetchPredictions = useCallback(
    (q: string) => {
      const myId = ++reqId.current;
      // Local matches paint immediately, so the field never looks dead while
      // the Maps script loads.
      const local = localMatches(q);
      setItems(local);
      setOpen(local.length > 0);
      setHighlight(-1);

      const service = serviceRef.current;
      if (!service) return;
      setLoading(true);
      const hasBias = bias?.lat != null && bias?.lng != null;
      service.getPlacePredictions(
        {
          input: q,
          componentRestrictions: { country: "IN" },
          ...(hasBias
            ? {
                location: new google.maps.LatLng(bias!.lat as number, bias!.lng as number),
                radius: 25000,
                strictBounds: true,
              }
            : {}),
        },
        (preds, status) => {
          if (myId !== reqId.current) return;
          setLoading(false);
          if (status === google.maps.places.PlacesServiceStatus.OK && preds?.length) {
            setItems(preds.map((p) => ({ id: p.place_id, label: p.description })));
            setOpen(true);
            setHighlight(-1);
          }
        },
      );
    },
    [bias, localMatches],
  );

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const q = e.target.value;
    setQuery(q);
    onChange(q);
    clearTimeout(timerRef.current);
    if (q.trim().length < 2) {
      reqId.current += 1;
      setItems([]);
      setOpen(false);
      setLoading(false);
      return;
    }
    timerRef.current = setTimeout(() => fetchPredictions(q.trim()), 220);
  };

  const pick = (item: { id: string; label: string }) => {
    setQuery(item.label);
    onChange(item.label);
    setItems([]);
    setOpen(false);
    setHighlight(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (open && items.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlight((h) => (h + 1) % items.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlight((h) => (h <= 0 ? items.length - 1 : h - 1));
        return;
      }
      if (e.key === "Escape") {
        setOpen(false);
        return;
      }
      if (e.key === "Enter" && highlight >= 0) {
        e.preventDefault();
        pick(items[highlight]);
        return;
      }
    }
    if (e.key === "Enter" && onEnterWithoutSuggestion) {
      e.preventDefault();
      onEnterWithoutSuggestion();
    }
  };

  return (
    <div ref={wrapRef} className="relative w-full">
      <input
        value={query}
        onChange={handleChange}
        onFocus={() => items.length > 0 && setOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listboxId}
        autoComplete="off"
        className={className}
      />
      {loading && (
        <Loader2 className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 animate-spin text-ink-4" />
      )}
      {open &&
        items.length > 0 &&
        rect &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            data-place-dropdown
            id={listboxId}
            role="listbox"
            style={{
              position: "fixed",
              top: rect.top,
              left: rect.left,
              width: Math.max(rect.width, 260),
              zIndex: 1100,
            }}
            className="bg-white rounded-xl shadow-[0_8px_32px_rgba(11,27,59,0.18)] border border-ink-7 overflow-hidden max-h-64 overflow-y-auto"
          >
            {items.map((item, i) => (
              <button
                key={`${item.id}-${i}`}
                type="button"
                role="option"
                aria-selected={i === highlight}
                onMouseEnter={() => setHighlight(i)}
                onClick={() => pick(item)}
                className={`w-full flex items-start gap-2.5 px-3 py-2.5 text-left text-xs text-ink-2 border-b border-ink-8 last:border-0 transition-colors hover:bg-primary-50 hover:text-primary-700 ${
                  i === highlight ? "bg-primary-50 text-primary-700" : ""
                }`}
              >
                <MapPin className="h-3.5 w-3.5 text-[#F05A22] shrink-0 mt-0.5" />
                <span className="line-clamp-2">{item.label}</span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
