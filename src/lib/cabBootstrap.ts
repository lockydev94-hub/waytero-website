// ============================================================
// Server-side bootstrap for the cab search widget.
//
// The trip-type pills and the city catalog are public feeds; fetching
// them at request time means the first paint carries the real pills
// (and the selected city) instead of "Loading trip types…" and
// "Select city". Shared by the homepage hero and the city-hub landing
// hero so both start from the same snapshot.
// File: src/lib/cabBootstrap.ts
// ============================================================

import { API_BASE } from "./apiBase";
import type { PublicCity, PublicTripType } from "@/services/cabService";

export interface CabBootstrap {
  tripTypes: PublicTripType[];
  cities: PublicCity[];
}

const EMPTY: CabBootstrap = { tripTypes: [], cities: [] };

export async function cabBootstrap(): Promise<CabBootstrap> {
  const read = async <T,>(path: string): Promise<T[]> => {
    try {
      const res = await fetch(`${API_BASE}${path}`, { next: { revalidate: 300 } });
      if (!res.ok) return [];
      const json = (await res.json()) as unknown;
      return Array.isArray(json) ? (json as T[]) : [];
    } catch {
      return [];
    }
  };
  const [tripTypes, cities] = await Promise.all([
    read<PublicTripType>("/public/cab/trip-types"),
    read<PublicCity>("/public/cab/cities"),
  ]);
  if (tripTypes.length === 0 && cities.length === 0) return EMPTY;
  return { tripTypes, cities };
}
