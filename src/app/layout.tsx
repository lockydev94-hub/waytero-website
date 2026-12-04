import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import Providers from "@/components/Providers";
import { publicCmsService } from "@/services/publicCms";
import { displayPhone } from "@/lib/supportPhone";
import { getLandingRefs } from "@/lib/landingIndex";
import { absoluteImage, appUrl } from "@/services/seoService";
import { BRAND } from "@/lib/brand";
import {
  getAvailability,
  hiddenServices,
  mentionsHiddenService,
  visibleServicesPhrase,
} from "@/lib/availability";

// Self-hosted at build time — no render-blocking request to fonts.gstatic.com,
// which is a Core Web Vitals (LCP/CLS) cost Google measures.
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

// Display face for headlines (the homepage hero, section titles). Jakarta's
// geometric-humanist letterforms match the shared design's headings; body
// copy stays on Inter. Both are self-hosted at build time.
const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  display: "swap",
  weight: ["600", "700", "800"],
  variable: "--font-jakarta",
});

// ── Global SEO defaults (overridden per page) ────────────────────────────────
// Static base metadata — favicon + OG image are filled in at request time by
// generateMetadata() from the backend platform profile (Settings → Platform
// Profile uploads), falling back to the bundled files below when the admin
// hasn't uploaded anything or the API is unreachable.
const BASE_METADATA: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL || "https://waytero.com"
  ),
  title: {
    default: `WayTero — ${BRAND.tagline}`,
    template: "%s | WayTero",
  },
  description:
    "Book cabs, hotels and Odisha tour packages in Bhubaneswar with upfront fares and verified drivers. One platform for customers, partners, drivers and hotels.",
  keywords: [
    "cab booking Bhubaneswar",
    "Bhubaneswar taxi",
    "Odisha tour packages",
    "hotels in Bhubaneswar",
    "WayTero",
    // The two-word spelling is what the Google Business Profile ("Way Tero
    // Travels") and the YouTube channel use, and what people type. Read from
    // the brand master so this list cannot drift from the JSON-LD aliases.
    ...BRAND.aliases,
  ],
  authors: [{ name: "WayTero", url: appUrl() }],
  creator: "WayTero",
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: appUrl(),
    siteName: "WayTero",
    title: `WayTero — ${BRAND.tagline}`,
    description:
      "Book cabs, hotels and Odisha tour packages in Bhubaneswar with upfront fares and verified drivers.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "WayTero — Travel OS",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `WayTero — ${BRAND.tagline}`,
    description: "Book cabs, hotels and Odisha tour packages in Bhubaneswar.",
    images: ["/og-image.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  // Search-engine ownership proof. Optional by design: the verification token
  // comes from the Search Console / Bing Webmaster account, so it is set as an
  // env var on the server rather than hardcoded — no token, no meta tag.
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION ||
  process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION
    ? {
        verification: {
          ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
            ? { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION }
            : {}),
          ...(process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION
            ? {
                other: {
                  "msvalidate.01":
                    process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION,
                },
              }
            : {}),
        },
      }
    : {}),
};

// Google only shows a site icon when it is square and a multiple of 48 px
// (48, 96, 144, 192, …). The bundled set covers the sizes Google, browsers and
// Android ask for; `/favicon.ico` carries 16/32/48 for legacy browsers and
// bookmarks. A 16px `shortcut` was the old value — too small for Google to
// accept as the search-result icon.
const STATIC_ICONS = {
  icon: [
    { url: "/favicon.ico", sizes: "48x48" },
    { url: "/favicon-48x48.png", type: "image/png", sizes: "48x48" },
    { url: "/favicon-96x96.png", type: "image/png", sizes: "96x96" },
    { url: "/favicon-192x192.png", type: "image/png", sizes: "192x192" },
    { url: "/favicon-480x480.png", type: "image/png", sizes: "480x480" },
  ],
  shortcut: "/favicon-32x32.png",
  apple: { url: "/apple-touch-icon.png", type: "image/png", sizes: "180x180" },
};

export async function generateMetadata(): Promise<Metadata> {
  const [profile, av] = await Promise.all([
    publicCmsService.getPlatformProfile(),
    getAvailability(),
  ]);

  // The static fallbacks name all three verticals. With one switched off the
  // default description and keywords have to follow the availability feed,
  // or every page that does not set its own metadata advertises it.
  const hidden = hiddenServices(av);
  const description: string = hidden.length
    ? `Book ${visibleServicesPhrase(av)} in Bhubaneswar with upfront fares and verified drivers. One platform for customers, partners and drivers.`
    : (BASE_METADATA.description ?? "");
  const keywords = hidden.length
    ? ((BASE_METADATA.keywords as string[]) ?? []).filter(
        (keyword) => !mentionsHiddenService(keyword, hidden),
      )
    : BASE_METADATA.keywords;

  // Admin-uploaded favicon (Cloudinary URL) wins over the bundled set. The
  // upload slot crops to 192×192 (a multiple of 48) so Google can use it, but
  // assets stored before that change may still be smaller, so no `sizes` is
  // declared here: claiming a size the file does not have is worse than
  // letting the crawler read the file itself.
  const icons = profile.favicon_url
    ? {
        icon: profile.favicon_url,
        shortcut: profile.favicon_url,
        apple: STATIC_ICONS.apple,
      }
    : STATIC_ICONS;

  // Admin-uploaded OG image (1200×630) drives social shares site-wide;
  // the homepage and per-service pages inherit it unless they override.
  const ogImage = profile.og_image_url
    ? [{ url: profile.og_image_url, width: 1200, height: 630, alt: "WayTero — Travel OS" }]
    : BASE_METADATA.openGraph?.images;

  return {
    ...BASE_METADATA,
    title: { default: `WayTero — ${profile.tagline}`, template: "%s | WayTero" },
    description,
    keywords,
    icons,
    openGraph: {
      ...(BASE_METADATA.openGraph as object),
      title: `WayTero — ${profile.tagline}`,
      description,
      images: ogImage,
    },
    twitter: {
      ...(BASE_METADATA.twitter as object),
      title: `WayTero — ${profile.tagline}`,
      description,
      images: profile.og_image_url ? [profile.og_image_url] : BASE_METADATA.twitter?.images,
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#1A56DB",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${jakarta.variable}`}>
      <body className="relative">
        <div aria-hidden className="pointer-events-none fixed inset-0 z-[1] bg-noise opacity-[0.4] mix-blend-overlay" />
        <RootJsonLd />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

/**
 * Organization + WebSite JSON-LD with the admin-configured support phone
 * (Settings → Platform Details) as the Organization contact number, the
 * admin-uploaded logo (Settings → Platform Profile) as the ImageObject logo,
 * and areaServed derived from the published landing pages' cities/states.
 * Server component; both fetches are ISR-cached (5 min).
 */
async function RootJsonLd() {
  const [profile, refs, av] = await Promise.all([
    publicCmsService.getPlatformProfile(),
    getLandingRefs(),
    getAvailability(),
  ]);
  const hidden = hiddenServices(av);
  const organizationDescription = hidden.length
    ? `Travel platform for ${visibleServicesPhrase(av)} in Bhubaneswar and Odisha.`
    : "Travel platform for cab booking in Bhubaneswar, hotels and curated Odisha tour packages.";
  const rawPhone = displayPhone(profile.support_phone);
  const telephone = rawPhone.startsWith("+")
    ? rawPhone
    : `+91-${rawPhone.replace(/\D/g, "")}`;

  const root = appUrl();
  const seen = new Set<string>();
  // Place pages are airports/stations, not cities. Labelling them as City was
  // a factual schema error; keep them as Place and let the place page itself
  // describe the Airport/TrainStation subtype.
  const areaServed = refs
    .map((r) => ({
      "@type":
        r.scope.kind === "state"
          ? "State"
          : r.scope.kind === "city"
            ? "City"
            : "Place",
      name: r.scope.display_name,
    }))
    .filter((a) => !seen.has(a.name) && seen.add(a.name));
  const sameAs = Object.values(profile.social_links).filter(Boolean);
  const officeAddress = profile.office_address || BRAND.officeAddress;
  // PostalAddress takes its parts separately. Google's Organization parser
  // wants addressLocality/addressRegion/postalCode to place the business on a
  // map; a single streetAddress string leaves it unplaced, which weakens the
  // local-entity signal behind the brand query. Pincode is read off the end of
  // the address the admin entered, and the city/state are only asserted when
  // the address actually names the primary city.
  const pincode = /(\d{6})\s*$/.exec(officeAddress)?.[1];
  const streetAddress = pincode
    ? officeAddress.replace(/\s*[-–—,]?\s*\d{6}\s*$/, "").trim()
    : officeAddress;
  const namesPrimaryCity = officeAddress
    .toLowerCase()
    .includes(BRAND.primaryCity.toLowerCase());

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": ["Organization", "TravelAgency"],
              "@id": `${root}/#organization`,
              name: "WayTero",
              // One entity, every spelling. Google split "Way Tero" into two
              // words and matched an unrelated song and a YouTube channel
              // instead of this site, because nothing on the page said the two
              // strings were the same business. `legalName` plus the alias set
              // is how schema.org links them — do not drop it in a refactor.
              alternateName: [...BRAND.aliases],
              legalName: BRAND.legalName,
              slogan: BRAND.tagline,
              url: root,
              ...(profile.logo_url
                ? { logo: { "@type": "ImageObject", url: absoluteImage(profile.logo_url) } }
                : {}),
              image: absoluteImage(profile.og_image_url),
              description: organizationDescription,
              telephone,
              email: profile.support_email || BRAND.email,
              address: {
                "@type": "PostalAddress",
                streetAddress,
                ...(namesPrimaryCity
                  ? {
                      addressLocality: BRAND.primaryCity,
                      addressRegion: BRAND.primaryState,
                    }
                  : {}),
                ...(pincode ? { postalCode: pincode } : {}),
                addressCountry: "IN",
              },
              contactPoint: {
                "@type": "ContactPoint",
                contactType: "customer support",
                telephone,
                email: profile.support_email || BRAND.email,
                areaServed: "IN",
                availableLanguage: "en",
              },
              ...(areaServed.length ? { areaServed } : {}),
              ...(sameAs.length ? { sameAs } : {}),
            },
            {
              "@type": "WebSite",
              "@id": `${root}/#website`,
              url: root,
              name: "WayTero",
              alternateName: [...BRAND.aliases],
              publisher: { "@id": `${root}/#organization` },
              inLanguage: "en-IN",
              potentialAction: {
                "@type": "SearchAction",
                target: {
                  "@type": "EntryPoint",
                  urlTemplate: `${root}/cabs/routes?q={search_term_string}`,
                },
                "query-input": "required name=search_term_string",
              },
            },
          ],
        })
          .replace(/</g, "\\u003c")
          .replace(/>/g, "\\u003e"),
      }}
    />
  );
}
