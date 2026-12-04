// ============================================================
// Starting fares for route cards.
//
// GET /public/routes/fares prices a batch of corridors against the same
// rate card the booking flow uses and returns the cheapest bookable
// outstation total per route (null when a route has no bookable vehicle).
// Every route listing — homepage band, /cabs/routes hub, related routes —
// reads from here so a card never prints a made-up "from" price.
//
// The endpoint accepts at most 60 slugs per call, so requests are chunked.
// File: src/lib/routeFares.ts
// ============================================================

import { API_BASE } from "@/lib/apiBase";

export interface RouteFareRow {
  slug: string;
  starting_fare: number | null;
  currency: string;
  vehicle_class: string | null;
  vehicle_label: string | null;
}

const MAX_SLUGS = 60;

/** Map of route slug → cheapest bookable fare. Routes absent from the map
 *  (no card row, no linked vehicle, API failure) are simply not priced. */
export async function fetchRouteStartingFares(
  slugs: string[],
  revalidate = 300,
): Promise<Map<string, number>> {
  const fares = new Map<string, number>();
  const unique = [...new Set(slugs.filter(Boolean))];

  for (let i = 0; i < unique.length; i += MAX_SLUGS) {
    const chunk = unique.slice(i, i + MAX_SLUGS);
    try {
      const res = await fetch(
        `${API_BASE}/public/routes/fares?slugs=${encodeURIComponent(chunk.join(","))}`,
        { next: { revalidate } },
      );
      if (!res.ok) continue;
      const data = (await res.json()) as { items?: RouteFareRow[] };
      for (const row of data.items ?? []) {
        if (row.slug && typeof row.starting_fare === "number") {
          fares.set(row.slug, row.starting_fare);
        }
      }
    } catch {
      // Distance-only cards are still correct; a failed fare read must not
      // take the listing down.
    }
  }

  return fares;
}

/** Whole rupees — a starting fare is a round thrice-checked estimate, not a
 *  paise-accurate quote. */
export function formatStartingFare(fare: number): string {
  return `From ₹${fare.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}
