// ============================================================
// Availability — one server-side snapshot of what the platform
// can actually deliver (GET /public/availability): is the service
// enabled AND does it have real supply. Disabled or supply-less
// verticals are hidden site-wide and their URLs 404 (owner
// decision: honest absence beats "coming soon" fakery).
//
// Fail-OPEN on fetch error: a backend blip must not 404 the whole
// site. The signal is advisory for links/sections and only gates
// page-level notFound() when the backend answered definitively.
// ============================================================

import { cache } from "react";
import { API_BASE } from "./apiBase";

export type ServiceKey = "CAB" | "HOTEL" | "TOUR";

export interface ServiceAvailability {
  active: boolean;
  supply_count: number;
  city_ids: number[];
}

export interface AvailabilitySnapshot {
  services: Record<ServiceKey, ServiceAvailability>;
}

const ALL_OK: AvailabilitySnapshot = {
  services: {
    CAB: { active: true, supply_count: 1, city_ids: [] },
    HOTEL: { active: true, supply_count: 1, city_ids: [] },
    TOUR: { active: true, supply_count: 1, city_ids: [] },
  },
};

export const getAvailability = cache(async (): Promise<AvailabilitySnapshot> => {
  try {
    const res = await fetch(`${API_BASE}/public/availability`, {
      next: { revalidate: 300 },
    });
    if (!res.ok) return ALL_OK;
    const data = (await res.json()) as AvailabilitySnapshot;
    if (!data?.services || !data.services.CAB || !data.services.HOTEL || !data.services.TOUR) {
      return ALL_OK;
    }
    return data;
  } catch {
    return ALL_OK;
  }
});

/** A vertical is visible only when enabled AND it has real supply. */
export function serviceVisible(av: AvailabilitySnapshot, key: ServiceKey): boolean {
  const s = av.services[key];
  return !!s && s.active && s.supply_count > 0;
}

export function hiddenServices(av: AvailabilitySnapshot): ServiceKey[] {
  return (["CAB", "HOTEL", "TOUR"] as ServiceKey[]).filter((k) => !serviceVisible(av, k));
}

// ── Copy filtering ──────────────────────────────────────────────────────────
// Admin-authored titles, descriptions and marketing copy often enumerate all
// three verticals. When one is switched off those words have to leave the
// sentence rather than the whole page. Same rules as the backend's
// landing-page sanitizer, kept in step with _HIDDEN_SERVICE_TERMS there.

const SERVICE_TERM_SOURCE: Record<ServiceKey, string> = {
  HOTEL: "hotels?|stays?|rooms?|nightly|accommodation",
  TOUR: "tour packages?|tours?|itinerar(?:y|ies)|holidays?",
  CAB: "cabs?|taxis?|drivers?",
};

function hiddenTermPattern(hidden: ServiceKey[]): RegExp | null {
  const terms = hidden.map((key) => SERVICE_TERM_SOURCE[key]).filter(Boolean);
  return terms.length ? new RegExp(`\\b(?:${terms.join("|")})\\b`, "i") : null;
}

/** True when the text names a vertical that is currently hidden. */
export function mentionsHiddenService(
  text: string | null | undefined,
  hidden: ServiceKey[],
): boolean {
  const pattern = hiddenTermPattern(hidden);
  return !!pattern && !!text && pattern.test(text);
}

function cleanListMention(sentence: string, noun: string): string {
  return sentence
    .replace(new RegExp(`,\\s*(?:${noun})\\s*,?\\s+or\\s+`, "i"), " or ")
    .replace(new RegExp(`^\\s*(?:${noun})\\s*(?:&|and)\\s+`, "i"), "")
    .replace(new RegExp(`\\b(?:${noun})\\s*,\\s*`, "i"), "")
    .replace(new RegExp(`,\\s*(?:${noun})\\s*(&|and)\\s+`, "i"), " $1 ")
    .replace(new RegExp(`\\s*(?:&|and)\\s+(?:${noun})\\b`, "i"), "")
    .replace(new RegExp(`,\\s*(?:${noun})\\b`, "i"), "");
}

/**
 * Remove references to hidden verticals from a sentence or paragraph.
 * Enumerations are repaired ("cabs, hotels & tours" → "cabs & tours"); a
 * sentence that only exists to sell the closed vertical is dropped, and a
 * paragraph left as a dangling fragment is dropped with it.
 */
export function stripHiddenServiceCopy(
  text: string | null | undefined,
  hidden: ServiceKey[],
): string {
  if (!text || hidden.length === 0) return text ?? "";
  const pattern = hiddenTermPattern(hidden);
  if (!pattern || !pattern.test(text)) return text;

  const nouns = hidden.map((key) => SERVICE_TERM_SOURCE[key]);
  const blocks: string[] = [];
  for (const paragraph of text.split("\n")) {
    if (!paragraph.trim()) {
      blocks.push("");
      continue;
    }
    if (!pattern.test(paragraph)) {
      blocks.push(paragraph);
      continue;
    }
    const kept: string[] = [];
    let salvageable = true;
    for (const sentence of paragraph.trim().split(/(?<=[.!?])\s+/)) {
      if (!pattern.test(sentence)) {
        kept.push(sentence);
        continue;
      }
      let cleaned = sentence;
      for (const noun of nouns) cleaned = cleanListMention(cleaned, noun);
      cleaned = cleaned
        .replace(/\s{2,}/g, " ")
        .replace(/\s+([,.;:!?])/g, "$1")
        .replace(/^[ ,;:—–-]+|[ ,;:—–-]+$/g, "");
      if (pattern.test(cleaned) || cleaned.split(/\s+/).length < 2) {
        salvageable = false;
        break;
      }
      kept.push(cleaned);
    }
    if (!salvageable) continue;
    let cleanedParagraph = kept.join(" ");
    if (/^[A-Z]/.test(paragraph) && cleanedParagraph) {
      cleanedParagraph = cleanedParagraph[0].toUpperCase() + cleanedParagraph.slice(1);
    }
    blocks.push(cleanedParagraph);
  }
  return blocks.join("\n").trim();
}

// CMS payloads carry admin-authored copy in nested `variant` objects. These
// keys are structural, not prose — sanitising them would break links, icons or
// the service binding itself.
const TREE_SKIP_KEYS = new Set([
  "href",
  "link",
  "link2",
  "url",
  "image",
  "image_url",
  "mobile_image_url",
  "icon",
  "icon_url",
  "logo_url",
  "og_image_url",
  "key",
  "id",
  "section_key",
  "service_type",
  "slug",
  "canonical_path",
  "target",
  "app_store_links",
  "social_links",
  "cta_link",
  "cta_link2",
]);

/**
 * Walk a CMS payload and strip references to hidden verticals from every
 * human-readable string, leaving structural keys (links, icons, ids) alone.
 * Used on the homepage bundle, whose band copy lives in admin-authored
 * `variant` objects rather than in React.
 */
export function stripHiddenServiceTree<T>(value: T, hidden: ServiceKey[]): T {
  if (hidden.length === 0) return value;
  const walk = (node: unknown, key: string | null): unknown => {
    if (typeof node === "string") {
      return key && TREE_SKIP_KEYS.has(key)
        ? node
        : stripHiddenServiceCopy(node, hidden);
    }
    if (Array.isArray(node)) return node.map((item) => walk(item, key));
    if (node && typeof node === "object") {
      return Object.fromEntries(
        Object.entries(node as Record<string, unknown>).map(([k, v]) => [
          k,
          walk(v, k),
        ]),
      );
    }
    return node;
  };
  return walk(value, null) as T;
}

/** Reader-facing plural for each vertical. */
export const SERVICE_LABELS: Record<ServiceKey, string> = {
  CAB: "cabs",
  HOTEL: "hotels",
  TOUR: "tour packages",
};

/**
 * "cabs, hotels and tour packages", filtered to what is actually open. Used
 * by copy and metadata that enumerate the platform's services, so a disabled
 * vertical never appears in a title, description or CTA.
 */
export function visibleServicesPhrase(av: AvailabilitySnapshot): string {
  const labels = (["CAB", "HOTEL", "TOUR"] as ServiceKey[])
    .filter((key) => serviceVisible(av, key))
    .map((key) => SERVICE_LABELS[key]);
  if (labels.length === 0) return "travel";
  if (labels.length === 1) return labels[0];
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

/** Service verticals → their site paths. Used by header/footer/homepage
 *  link filtering so hidden verticals are never advertised. */
export const SERVICE_PATHS: Record<ServiceKey, string> = {
  CAB: "/cabs",
  HOTEL: "/hotels",
  TOUR: "/tours",
};

/** CMS links are often written in the singular (`/hotel`, `/cab`, `/tour`) —
 *  the redirect fixes the URL, but link filtering has to recognise them too,
 *  or a hidden vertical keeps advertising itself on the homepage. */
function serviceBases(key: ServiceKey): string[] {
  const plural = SERVICE_PATHS[key];
  return [plural, plural.replace(/s$/, "")];
}

function underPath(href: string, base: string): boolean {
  return href === base || href.startsWith(`${base}/`) || href.startsWith(`${base}?`);
}

/** True when a (possibly CMS-configured) href points into a hidden
 *  vertical, e.g. "/tours/konark-sun-temple" when TOUR is hidden. */
export function isHiddenHref(
  href: string | null | undefined,
  hidden: ServiceKey[],
): boolean {
  if (!href || hidden.length === 0) return false;
  // Compare the path only: `/hotels?city=puri` and `/hotels/` both point into
  // the vertical, and an absolute CMS link must not slip through either.
  const path = href
    .replace(/^https?:\/\/[^/]+/i, "")
    .split("?")[0]
    .split("#")[0]
    .replace(/\/+$/, "") || "/";
  return hidden.some((k) => serviceBases(k).some((base) => underPath(path, base)));
}
