import type { CabReviewSummary } from "@/lib/cabFleet";

/**
 * GuestReviews — the visible face of the review structured data.
 *
 * Search engines only accept review markup for feedback a visitor can also
 * read on the page, so this renders the same approved rows the JSON-LD
 * carries: the real average, the real count and the published comments.
 * Nothing renders while the database has no approved review.
 */
export default function GuestReviews({
  summary,
  subject,
}: {
  summary: CabReviewSummary;
  subject: string;
}) {
  if (!summary.total_reviews || summary.items.length === 0) return null;
  const rounded = summary.average_rating.toFixed(1);
  return (
    <section className="mt-10" aria-label="Guest reviews">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-ink">Guest reviews</h2>
          <p className="mt-1 text-xs text-ink-4">
            Published feedback from travellers who booked {subject} and left a
            rating after the trip. Every review below was approved before it
            went live.
          </p>
        </div>
        <p className="flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-sm font-bold text-amber-700">
          <span aria-hidden="true">★</span>
          {rounded} / 5 · {summary.total_reviews}{" "}
          {summary.total_reviews === 1 ? "review" : "reviews"}
        </p>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {summary.items.map((review, i) => {
          const date = new Date(review.date);
          return (
            <article
              key={`${review.author}-${review.date}-${i}`}
              className="rounded-2xl border border-ink-7 bg-white p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-ink">{review.author}</p>
                <span
                  className="text-xs font-semibold text-amber-500"
                  aria-label={`${review.rating} out of 5`}
                >
                  <span aria-hidden="true">
                    {"★".repeat(review.rating)}
                    {"☆".repeat(Math.max(0, 5 - review.rating))}
                  </span>
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">
                {review.text}
              </p>
              <p className="mt-2 text-[11px] text-ink-4">
                {Number.isNaN(date.getTime())
                  ? review.date
                  : date.toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                {review.city ? ` · ${review.city}` : ""}
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
