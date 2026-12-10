"use client";

// Client-side read of the platform tax switch (results page, booking modals,
// hotel detail). One request per page load, shared by every component that
// asks; the neutral fallback keeps copy truthful if the call fails.

import { useEffect, useState } from "react";
import { API_BASE } from "./apiBase";
import {
  normalizeTaxConfig,
  TAX_FALLBACK,
  type PublicTaxConfig,
} from "./taxConfig";

let cached: PublicTaxConfig | null = null;
let inflight: Promise<PublicTaxConfig> | null = null;

function loadTaxConfig(): Promise<PublicTaxConfig> {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = fetch(`${API_BASE}/public/tax-config`)
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        cached = raw ? normalizeTaxConfig(raw) : TAX_FALLBACK;
        return cached;
      })
      .catch(() => TAX_FALLBACK)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

export function useTaxConfig(): PublicTaxConfig {
  // Before the switch is known, claim nothing: a page that says "GST added"
  // while the platform is not charging tax is a wrong price, whereas a page
  // that says "Upfront fare" and then adds the GST note is only less detailed.
  const [config, setConfig] = useState<PublicTaxConfig>(
    cached ?? { ...TAX_FALLBACK, gstEnabled: false },
  );
  useEffect(() => {
    let alive = true;
    loadTaxConfig().then((next) => {
      if (alive) setConfig(next);
    });
    return () => {
      alive = false;
    };
  }, []);
  return config;
}
