// ============================================================
// taxConfig — the platform's live GST switch, as the website reads it.
//
// The admin sets GST_ENABLED and GST_RATE in Settings → Platform →
// Tax/GST. The fare engine, invoice PDFs and reports already obey that
// switch; the website's tax copy must obey it too. When the switch is off
// the words "GST" and "tax" are not shown at all — a line saying "no GST
// charged" still puts the tax in front of the customer for a charge the
// platform does not levy. Copy helpers live here so every page words it the
// same way; data helpers live in taxConfig.server.ts / useTaxConfig.ts.
// ============================================================

export interface PublicTaxConfig {
  gstEnabled: boolean;
  /** Configured customer GST rate. Meaningful only when gstEnabled. */
  gstRatePct: number | null;
  /** Active hotel slab percentages (tariff-based, not one flat rate). */
  hotelGstSlabs: number[];
}

/** If the config call fails, do not claim "no GST" — say GST without a
 *  rate, which is true whichever way the platform switch is set. */
export const TAX_FALLBACK: PublicTaxConfig = {
  gstEnabled: true,
  gstRatePct: null,
  hotelGstSlabs: [],
};

export function normalizeTaxConfig(raw: unknown): PublicTaxConfig {
  const r = (raw ?? {}) as Record<string, unknown>;
  const rate = Number(r.gst_rate_pct);
  const slabs = Array.isArray(r.hotel_gst_slabs)
    ? r.hotel_gst_slabs.map(Number).filter((n) => Number.isFinite(n))
    : [];
  return {
    gstEnabled: r.gst_enabled === true,
    gstRatePct: Number.isFinite(rate) && rate > 0 ? rate : null,
    hotelGstSlabs: slabs,
  };
}

/** " (5%)" when a rate is configured, otherwise "". */
export function taxRateSuffix(cfg: PublicTaxConfig): string {
  if (!cfg.gstEnabled || cfg.gstRatePct == null) return "";
  return ` (${Number(cfg.gstRatePct.toFixed(2))}%)`;
}

/** Results card footer under the upfront fare. */
export function cabUpfrontTaxNote(cfg: PublicTaxConfig): string {
  return cfg.gstEnabled
    ? `Upfront fare · GST${taxRateSuffix(cfg)} added at trip close`
    : "Upfront fare";
}

/** Booking review total note, just before Confirm & Book. */
export function bookingTaxNote(cfg: PublicTaxConfig): string {
  return cfg.gstEnabled
    ? `GST${taxRateSuffix(cfg)} added at trip close`
    : "Final fare confirmed at trip close";
}

/** Route-page paragraph under the vehicle cards. */
export function routeTaxNote(cfg: PublicTaxConfig): string {
  return cfg.gstEnabled
    ? "Prices exclude GST and tolls unless a row says otherwise."
    : "Prices exclude tolls unless a row says otherwise.";
}

/** Per-km fallback table footnote on /cabs/[trip]. */
export function tripFareTaxNote(cfg: PublicTaxConfig): string {
  return cfg.gstEnabled
    ? "Fares exclude GST and tolls where applicable."
    : "Fares exclude tolls where applicable.";
}

/** /cabs/prices note. */
export function priceListTaxNote(cfg: PublicTaxConfig): string {
  return cfg.gstEnabled
    ? "Prices are pre-tax and per vehicle, not per passenger."
    : "Prices are per vehicle, not per passenger.";
}

/** Landing fare-table subtitle clause; empty when tax is off. */
export function fareTableTaxNote(cfg: PublicTaxConfig): string {
  return cfg.gstEnabled
    ? `GST of ${cfg.gstRatePct ?? "the applicable rate"}% is added at checkout.`
    : "";
}

/** Hotel detail bullet / checkout line. */
export function hotelTaxLine(cfg: PublicTaxConfig): string {
  return cfg.gstEnabled
    ? "GST shown at checkout"
    : "the price shown is what you pay";
}

/** Hero "cab packages from ₹X" tag; empty when tax is off. */
export function heroTaxNote(cfg: PublicTaxConfig): string {
  return cfg.gstEnabled ? "GST extra" : "";
}

/**
 * Drop FAQ entries that only exist to explain a tax charge when the platform
 * does not charge one. Questions and answers are written for customers, so a
 * tax keyword is the reliable marker — no separate tag to keep in sync.
 */
export function visibleFaqs<T extends { question: string; answer: string }>(
  faqs: T[],
  cfg: PublicTaxConfig,
): T[] {
  if (cfg.gstEnabled) return faqs;
  return faqs.filter(
    (f) => !/\b(gst|tax|taxes|taxable)\b/i.test(`${f.question} ${f.answer}`),
  );
}
