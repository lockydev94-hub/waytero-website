// Server-side read of the platform tax switch. Used by server components
// (route/trip/price pages) so their tax copy matches admin settings.

import { API_BASE } from "./apiBase";
import {
  normalizeTaxConfig,
  TAX_FALLBACK,
  type PublicTaxConfig,
} from "./taxConfig";

export async function fetchTaxConfig(): Promise<PublicTaxConfig> {
  try {
    const res = await fetch(`${API_BASE}/public/tax-config`, {
      // Short cache: an admin toggling GST expects the site to follow soon.
      next: { revalidate: 60 },
    });
    if (!res.ok) return TAX_FALLBACK;
    return normalizeTaxConfig(await res.json());
  } catch {
    return TAX_FALLBACK;
  }
}
