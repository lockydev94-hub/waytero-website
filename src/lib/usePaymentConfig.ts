"use client";

// ============================================================
// usePaymentConfig — whether the platform takes money online, and how much of
// it up front, as the website reads it.
//
// The admin sets the Razorpay keys and the advance percent in Settings →
// Payments. /public/payments/config exposes only `enabled` and
// `advance_percent`; when the gateway is off, or the advance is the full fare
// or nothing, no advance is collected — so no page may offer one. Until the
// answer is known we assume no advance: a page that quietly collects the full
// amount is correct, a page that asks for an advance the platform cannot take
// is not.
// ============================================================

import { useEffect, useState } from "react";
import { API_BASE } from "./apiBase";

export interface PublicPaymentConfig {
  enabled: boolean;
  advancePercent: number;
  /** True only when a partial payment is both possible and configured. */
  advanceEnabled: boolean;
}

const NO_ADVANCE: PublicPaymentConfig = {
  enabled: false,
  advancePercent: 0,
  advanceEnabled: false,
};

let cached: PublicPaymentConfig | null = null;
let inflight: Promise<PublicPaymentConfig> | null = null;

function normalize(raw: unknown): PublicPaymentConfig {
  const r = (raw ?? {}) as Record<string, unknown>;
  const percent = Number(r.advance_percent);
  const enabled = r.enabled === true;
  return {
    enabled,
    advancePercent: Number.isFinite(percent) ? percent : 0,
    advanceEnabled: enabled && Number.isFinite(percent) && percent > 0 && percent < 100,
  };
}

function loadPaymentConfig(): Promise<PublicPaymentConfig> {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = fetch(`${API_BASE}/public/payments/config`)
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        cached = raw ? normalize(raw) : NO_ADVANCE;
        return cached;
      })
      .catch(() => NO_ADVANCE)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

export function usePaymentConfig(): PublicPaymentConfig {
  const [config, setConfig] = useState<PublicPaymentConfig>(cached ?? NO_ADVANCE);
  useEffect(() => {
    let alive = true;
    loadPaymentConfig().then((next) => {
      if (alive) setConfig(next);
    });
    return () => {
      alive = false;
    };
  }, []);
  return config;
}

export function useAdvanceEnabled(): boolean {
  return usePaymentConfig().advanceEnabled;
}
