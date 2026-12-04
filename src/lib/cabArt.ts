// ============================================================
// cabArt — bundled studio renders, used when the catalogue has no photo.
//
// The admin can upload a per-model image, but until one exists the website
// would paint an empty tile for every car. These transparent renders are
// grouped by vehicle category, exactly like the customer app's `cab_art`,
// so a body type always gets the right silhouette instead of a generic car
// glyph or a blank rectangle.
// ============================================================

const ART: Record<string, string> = {
  hatchback: "/assets/cabs/hatchback.webp",
  sedan: "/assets/cabs/sedan.webp",
  premium: "/assets/cabs/premium-sedan.webp",
  suv: "/assets/cabs/suv.webp",
};

/**
 * Model-specific studio photos, keyed by the model slug the catalogue serves.
 * These fill the gap until an admin uploads a photo to the motor master; the
 * card still prefers the uploaded `image_url` when one exists.
 */
const MODEL_PHOTOS: Record<string, string> = {
  "honda-amaze": "/assets/cabs/models/honda-amaze.jpg",
  "hyundai-aura": "/assets/cabs/models/hyundai-aura.jpg",
  "chevrolet-tavera": "/assets/cabs/models/chevrolet-tavera.jpg",
  "toyota-innova-crysta": "/assets/cabs/models/toyota-innova-crysta.jpg",
  "force-tempo-traveller-13d":
    "/assets/cabs/models/force-tempo-traveller-13d.jpg",
  "sml-bus-13d": "/assets/cabs/models/sml-bus-13d.jpg",
};

export function cabModelPhoto(slug?: string | null): string | null {
  return MODEL_PHOTOS[(slug ?? "").trim()] ?? null;
}

/**
 * Body-type render for a vehicle category (`SEDAN`, `MUV`, `PREMIUM_MUV`,
 * `TEMPO_TRAVELLER`, …). Returns null when the category is a van/bus, where a
 * car silhouette would be wrong — the card then falls back to its own glyph.
 *
 * Order matters: `PREMIUM_MUV` must reach the SUV art before the premium
 * match, or a people carrier would be drawn as a luxury sedan.
 */
export function cabArtAsset(categoryName?: string | null): string | null {
  const name = (categoryName ?? "").toLowerCase();
  if (!name) return null;
  if (/hatch|mini/.test(name)) return ART.hatchback;
  if (/suv|muv|crossover|mpv/.test(name)) return ART.suv;
  if (/premium|luxury|executive|business/.test(name)) return ART.premium;
  if (/sedan|saloon|compact/.test(name)) return ART.sedan;
  return null;
}
