import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Two `next dev` processes in one project share .next and corrupt each
  // other's output, so _qa/offline-contact-qa.js renders into its own copy.
  distDir: process.env.WAYTERO_DIST_DIR ?? ".next",

  // ── Image domains for WayTero (MinIO, CDN, Cloudinary etc.)
  images: {
    remotePatterns: [
      {
        protocol: "http",
        hostname: "localhost",
        port: "9000",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "cdn.waytero.com",
        pathname: "/**",
      },
      // Cloudinary — used by admin CMS media uploader
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
        pathname: "/**",
      },
      // Allow any https image source as fallback (logo_url set by admin)
      {
        protocol: "https",
        hostname: "**",
      },
    ],
  },

  // ── SEO: trailing slash consistency
  trailingSlash: false,

  // ── 301s: the two hand-coded city families retired by the [slug] landing
  // engine. Redirects run before the filesystem, so old inbound links and
  // indexed URLs keep working and hand their equity to the new pages.
  // Singular service names are common typed/bookmarked URLs, so send them to
  // the canonical listing routes (and keep their subpaths intact).
  async redirects() {
    return [
      { source: "/cab", destination: "/cabs", permanent: true },
      { source: "/cab/:path*", destination: "/cabs/:path*", permanent: true },
      { source: "/hotel", destination: "/hotels", permanent: true },
      { source: "/hotel/:path*", destination: "/hotels/:path*", permanent: true },
      { source: "/tour", destination: "/tours", permanent: true },
      { source: "/tour/:path*", destination: "/tours/:path*", permanent: true },
      {
        source: "/hotels/city/:slug",
        destination: "/hotel-booking-in-:slug",
        permanent: true,
      },
      // /destinations is a real, published family again (migration 0119):
      // destination pages sit at /destinations/{slug}. The old redirect to
      // /tour-packages-in-{slug} was retired with it — leaving it here would
      // 301 every destination page before Next could render it.
    ];
  },

  // ── Security headers
  // http:// and www already 301 to https://waytero.com at the edge; HSTS is
  // the browser-side half of that guarantee, so a first visit (or a typed
  // http:// URL that never reaches the redirect) is upgraded automatically.
  // No `preload` until the domain is submitted to the preload list — that
  // submission is effectively irreversible.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
        ],
      },
    ];
  },

  // ── API proxy to backend (avoids CORS in dev / SSR)
  // NEXT_PUBLIC_API_URL is the full API base (e.g. http://localhost:8000/api/v1),
  // so the rewrite appends only the matched path — no double /api/v1.
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1"}/:path*`,
      },
    ];
  },
};

export default nextConfig;
