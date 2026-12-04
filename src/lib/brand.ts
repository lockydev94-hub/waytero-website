// ============================================================
// WAYTERO — BRAND MASTER (owner-approved, 2026-10-15)
//
// Single source of FALLBACK brand facts. The database is the primary
// source: system_configurations (SUPPORT_PHONE, SUPPORT_EMAIL,
// OFFICE_ADDRESS, PLATFORM_TAGLINE, SOCIAL_*, SEO_PAGE_*) is exposed via
// GET /public/platform-profile and GET /public/site-seo, and the CMS
// header/footer singletons feed /public/homepage. These constants are
// only used when a DB value is empty or the API is unreachable — they
// are the owner-supplied facts (WAYTERO-PROJECT-MASTER), not demo data.
// Never add invented stats, testimonials or unverified claims here.
// ============================================================

export const BRAND = {
  name: "WayTero",
  /**
   * The registered entity. Google's Organization parser reads `legalName` and
   * `alternateName` to decide which strings point at the same business, so the
   * legal spelling lives here rather than being retyped in JSON-LD.
   */
  legalName: "WayTero Travel Technologies Pvt Ltd",
  /**
   * ── Name variants (READ BEFORE "FIXING" THE SPELLING) ──────────────────
   * "WayTero" stays the canonical, visible name because it is the domain
   * (waytero.com), the logo lockup and the social handles (@WayTero,
   * waytero.official, facebook.com/WayTero). The brand is also written
   * "Way Tero" — that is the Google Business Profile name ("Way Tero
   * Travels") and the YouTube channel — and customers type it that way.
   *
   * Renaming the site to two words would break the strongest signal the
   * domain has (an exact-name match) without fixing the actual problem,
   * which is that Google cannot tell these spellings are one business. So
   * every variant is declared as an alias instead: one entity, many names.
   * Used by the root Organization/WebSite JSON-LD, metadata keywords and the
   * footer "also known as" line.
   */
  // Only spellings that actually exist in the world are listed. Google's
  // guidance is that alternateName names the same entity — padding it with
  // guessed permutations adds nothing and reads as stuffing.
  aliases: ["Way Tero", "Way Tero Travels", "WayTero Travels"],
  /** Plain-language alias line for crawlable body copy (footer, /about). */
  knownAs: "WayTero — also written Way Tero (Way Tero Travels)",
  tagline: "Explore More. Travel Better.",
  website: "waytero.com",
  // ── Service area (owner rule) ─────────────────────────────────────────
  // WayTero sells cab supply in Bhubaneswar only; every other Odisha town is a
  // DESTINATION we drive to, not a city we serve. Metadata, schema and body
  // copy use these two literals instead of the old "India" wording, which
  // made every page compete on national terms it cannot rank — or deliver — for.
  primaryCity: "Bhubaneswar",
  primaryState: "Odisha",
  /** "Bhubaneswar, Odisha" — use where both city and state read naturally. */
  serviceArea: "Bhubaneswar, Odisha",
  phone: "7978322649",
  email: "support@waytero.com",
  officeAddress: "Avinue Appartment, Gothapatana, Bhubaneswar - 751003",
  // Owner-stated desk hours. There is no public endpoint for them, so this is
  // the single place the literal lives — /contact and the CTA microcopy both
  // read it rather than repeating the string.
  officeHours: "Mon–Sat, 10:00 AM – 7:00 PM IST",
} as const;

/** Official social profiles — exactly the ones the owner confirmed. */
export const BRAND_SOCIALS: Record<string, string> = {
  youtube: "https://www.youtube.com/@WayTero",
  instagram: "https://www.instagram.com/waytero.official/",
  facebook: "https://www.facebook.com/WayTero",
};

/** wa.me link for the owner-approved phone (fallback when DB empty). */
export function waHref(phoneDigits: string | null | undefined): string {
  const digits = (phoneDigits ?? "").replace(/\D/g, "") || BRAND.phone;
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
}
