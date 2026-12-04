"use client";

/**
 * /tours — Real-world tour package listing.
 *
 * URL is the source of truth: destination, duration, persons, package_type,
 * price range, sort. Results are queried from /public/tours/packages.
 *
 * The hero, the stats strip and every band under the results live in
 * page.tsx as server output — this file is only the client island that owns
 * the interactive listing, because it must react to the URL. The destinations
 * grid and the result count are handed in as props so a crawler and a
 * first-time visitor see the same page.
 *
 * Doc Ref: BRD_PART_5_TOUR_PACKAGE_MANAGEMENT §6
 */

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Container } from "@/components/ui";
import TourFilters, { readFiltersFromParams, type InclusionLine } from "@/components/tours/TourFilters";
import TourCard from "@/components/tours/TourCard";
import { Loader2, SearchX, Search as SearchIcon, RefreshCcw, ArrowUpRight } from "lucide-react";
import { tourService, type PublicTourPackage, type PublicTourDestination } from "@/services/tourService";
import { citySlug } from "@/lib/citySlug";
import { tourCityPath } from "@/lib/cityRoutes";

export default function ToursListingPage({
  destinations = [],
  total: serverTotal = 0,
  inclusions = [],
}: {
  destinations?: PublicTourDestination[];
  total?: number;
  // The most-declared inclusion lines, counted server-side, so the sidebar
  // can state what a tour covers without a second fetch.
  inclusions?: InclusionLine[];
}) {
  const router = useRouter();
  const rawParams = useSearchParams();
  const params = useMemo(() => rawParams ?? new URLSearchParams(), [rawParams]);
  const filters = useMemo(() => readFiltersFromParams(params), [params]);
  // `?city=bhubaneswar` is resolved against the destination feed the page
  // already received; the API still filters on the numeric id.
  const filterCityId = useMemo(
    () =>
      filters.city_id ??
      destinations.find((d) => citySlug(d.city_name) === filters.city)?.city_id ??
      null,
    [filters, destinations],
  );

  const [items, setItems] = useState<PublicTourPackage[]>([]);
  const [total, setTotal] = useState(serverTotal);
  const [page, setPage] = useState(Number(params.get("page") ?? 1));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Main results
  useEffect(() => {
    setLoading(true);
    setError(null);
    setPage(1); // reset to first page on filter change
    tourService
      .searchAll({
        destination: filters.destination || undefined,
        city_id: filterCityId ?? undefined,
        duration: filters.duration || undefined,
        package_type: filters.package_type || undefined,
        persons: filters.persons || undefined,
        min_price: filters.min_price === "" ? undefined : Number(filters.min_price),
        max_price: filters.max_price === "" ? undefined : Number(filters.max_price),
        sort: filters.sort,
        page: 1,
        page_size: 12,
      })
      .then(res => {
        setItems(res.items);
        setTotal(res.total);
        if (res.items.length === 0 && !filters.destination) {
          setError("No tours match your filters yet. Try widening the price range or removing a filter.");
        } else if (res.items.length === 0) {
          setError(`No tours match "${filters.destination}". Try a different destination.`);
        }
      })
      .catch(e => setError(e instanceof Error ? e.message : "Failed to load tours"))
      .finally(() => setLoading(false));
  }, [filters, filterCityId]);

  const loadMore = () => {
    const nextPage = page + 1;
    setLoading(true);
    tourService
      .searchAll({
        destination: filters.destination || undefined,
        city_id: filterCityId ?? undefined,
        duration: filters.duration || undefined,
        package_type: filters.package_type || undefined,
        persons: filters.persons || undefined,
        min_price: filters.min_price === "" ? undefined : Number(filters.min_price),
        max_price: filters.max_price === "" ? undefined : Number(filters.max_price),
        sort: filters.sort,
        page: nextPage,
        page_size: 12,
      })
      .then(res => {
        setItems(prev => [...prev, ...res.items]);
        setPage(nextPage);
      })
      .catch(e => setError(e instanceof Error ? e.message : "Failed to load more tours"))
      .finally(() => setLoading(false));
  };

  const hasMore = items.length < total;

  return (
    <div className="bg-gradient-to-b from-accent-50/50 via-white to-white">
      {/* ── Popular destinations strip (when no filter) ────── */}
      {destinations.length > 0 && !filters.destination && !filters.city && !filters.city_id && (
        <Container size="xl" className="py-8">
          <div className="flex items-end justify-between mb-4">
            <div>
              <h2 className="text-xl font-extrabold text-ink">Popular destinations</h2>
              <p className="text-sm text-ink-3">Cities on WayTero with live tour packages</p>
            </div>
          </div>
          {/* The city hero is the same 3:2 poster the admin uploads for tours
              (1200×800), and its title is printed inside the artwork. The card
              therefore uses that ratio and keeps all labels below the image, so
              neither the picture nor the baked-in text is cropped or covered. */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            {destinations.slice(0, 6).map(d => (
              <Link
                key={d.city_id}
                href={tourCityPath(d.city_name)}
                className="group overflow-hidden rounded-2xl bg-white shadow-wt hover:shadow-wt-lg transition-all hover:-translate-y-0.5"
              >
                <div className="relative aspect-[3/2] overflow-hidden bg-ink-9">
                  {d.hero_image_url ? (
                    <Image
                      src={d.hero_image_url}
                      alt={d.city_name}
                      fill
                      sizes="(max-width: 640px) 50vw, 360px"
                      className="object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-primary-700 to-accent-800" />
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-left">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-extrabold leading-tight text-ink group-hover:text-primary-700 transition-colors">
                      {d.city_name}
                    </div>
                    <div className="mt-0.5 text-[11px] text-ink-4">
                      {d.package_count} tour{d.package_count === 1 ? "" : "s"}
                    </div>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-primary-600 opacity-70 group-hover:opacity-100 transition-opacity" />
                </div>
              </Link>
            ))}
          </div>
        </Container>
      )}

      {/* ── Filter sidebar + Results grid ───────────────────── */}
      <Container size="xl" className="py-8">
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6">
          {/* Sidebar */}
          <TourFilters
            cities={destinations.map(d => ({ id: d.city_id, name: d.city_name, state_name: d.state_name }))}
            inclusions={inclusions}
            tourCount={total}
          />

          {/* Results */}
          <div>
            {loading && items.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 gap-3">
                <Loader2 className="h-10 w-10 text-primary-600 animate-spin" />
                <p className="text-sm text-ink-3">Finding the best tours for you…</p>
              </div>
            ) : items.length === 0 ? (
              <div className="rounded-3xl bg-white shadow-wt p-10 text-center">
                <div className="mx-auto h-16 w-16 rounded-full bg-ink-9 grid place-items-center mb-4">
                  <SearchX className="h-7 w-7 text-ink-4" />
                </div>
                <h3 className="text-lg font-extrabold text-ink">No tours match your filters</h3>
                <p className="mt-1 text-sm text-ink-3 max-w-md mx-auto">{error}</p>
                <div className="mt-5 flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => router.replace("/tours")}
                    className="inline-flex items-center gap-2 rounded-full bg-primary-600 px-4 py-2 text-sm font-bold text-white hover:bg-primary-700"
                  >
                    <RefreshCcw className="h-3.5 w-3.5" />
                    Reset filters
                  </button>
                  <button
                    type="button"
                    onClick={() => router.push("/")}
                    className="inline-flex items-center gap-2 rounded-full border border-ink-7 px-4 py-2 text-sm font-bold text-ink-3 hover:bg-ink-9"
                  >
                    Back to home
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Results summary bar */}
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-ink-3">
                    <b className="text-ink">{total}</b> tour{total === 1 ? "" : "s"} found
                    {filters.destination && (
                      <> for <b className="text-ink">"{filters.destination}"</b></>
                    )}
                  </p>
                  {items.length < total && (
                    <p className="text-xs text-ink-4">
                      Showing {items.length} of {total}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
                  {items.map(tour => (
                    <TourCard key={tour.id} tour={tour} />
                  ))}
                </div>

                {hasMore && (
                  <div className="mt-8 flex justify-center">
                    <button
                      type="button"
                      onClick={loadMore}
                      disabled={loading}
                      className="inline-flex items-center gap-2 rounded-full border border-ink-7 bg-white px-6 py-3 text-sm font-bold text-ink-2 shadow-wt hover:bg-ink-9 disabled:opacity-60"
                    >
                      {loading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <SearchIcon className="h-4 w-4" />
                      )}
                      Load more tours
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </Container>
    </div>
  );
}
