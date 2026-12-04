#!/usr/bin/env node
// ============================================================
// Submit every URL in sitemap.xml to IndexNow (Bing, Yandex, Seznam, Naver).
//
// Google does not participate in IndexNow, so this is not a Google-indexing
// shortcut — it is the fast lane for the engines that do accept a push, and it
// costs one request. Google still discovers pages through sitemap.xml and
// internal links.
//
// Usage:
//   node scripts/indexnow.mjs                  # production sitemap
//   node scripts/indexnow.mjs https://staging.example.com
//
// The key below must match the file served at /<key>.txt in this app's public/
// directory; IndexNow verifies ownership that way.
// ============================================================

const KEY = "b7cdf118ca22e37bd1818f09c9b278fe";
const BASE = (process.argv[2] || "https://waytero.com").replace(/\/$/, "");

async function main() {
  const sitemap = await fetch(`${BASE}/sitemap.xml`).then((r) => {
    if (!r.ok) throw new Error(`sitemap ${r.status}`);
    return r.text();
  });

  const urls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  if (!urls.length) throw new Error("no URLs found in sitemap");

  const res = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      host: new URL(BASE).host,
      key: KEY,
      keyLocation: `${BASE}/${KEY}.txt`,
      urlList: urls,
    }),
  });

  // 200 = accepted, 202 = accepted with key still being validated.
  console.log(`IndexNow: ${res.status} for ${urls.length} URLs`);
  if (!res.ok && res.status !== 202) {
    console.error(await res.text());
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
