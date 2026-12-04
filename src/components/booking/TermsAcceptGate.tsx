"use client";

/**
 * TermsAcceptGate — the read-and-accept block used by the cab, hotel and tour
 * booking modals.
 *
 * The bullet list starts collapsed so the modal stays short; the acceptance
 * checkbox is always visible and the caller disables its confirm button until
 * `accepted` is true. Conditions always come from the server (package terms,
 * hotel policies, the live refund ladder) — never typed into the component.
 *
 * Doc Ref: public_legal_api.py (cancellation-policy), tour/api.py
 * (terms_and_conditions), public_hotel_api.py (hotel_policies)
 */

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { PublicHotelPolicy } from "@/services/hotelService";

/** Split free text into one condition per line, stripping operator bullets. */
export function conditionLines(text?: string | null): string[] {
  const raw = (text ?? "").trim();
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^(?:[-–—•*·]|\d+[.)])\s*/, ""))
    .filter((line) => line !== "");
}

/** A hotel's own published policies, one line each. */
export function hotelPolicyLines(
  policy?: PublicHotelPolicy | null,
): string[] {
  if (!policy) return [];
  return [
    ...(policy.check_in_time ? [`Check-in from ${policy.check_in_time}.`] : []),
    ...(policy.check_out_time ? [`Check-out by ${policy.check_out_time}.`] : []),
    ...conditionLines(policy.cancellation_policy_text),
    ...conditionLines(policy.house_rules),
  ];
}

export interface TermsAcceptGateProps {
  terms: string[];
  accepted: boolean;
  onAcceptedChange: (value: boolean) => void;
  title?: string;
  /** Shown under the title while collapsed. */
  hint?: string;
}

export default function TermsAcceptGate({
  terms,
  accepted,
  onAcceptedChange,
  title = "Terms & conditions",
  hint,
}: TermsAcceptGateProps) {
  const [open, setOpen] = useState(false);
  if (terms.length === 0) return null;

  return (
    <div className="rounded-xl border border-ink-8 bg-white">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
      >
        <span className="flex-1">
          <span className="block text-sm font-bold text-ink">{title}</span>
          <span className="mt-0.5 block text-[11px] text-ink-4">
            {open
              ? "Tap to hide"
              : hint ?? `${terms.length} conditions · read before you book`}
          </span>
        </span>
        <ChevronDown
          size={18}
          className={`shrink-0 text-ink-4 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      <label className="flex cursor-pointer items-start gap-2.5 border-t border-ink-8 px-4 py-3">
        <input
          type="checkbox"
          checked={accepted}
          onChange={(e) => onAcceptedChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 rounded border-ink-5 accent-primary-600"
        />
        <span
          className={`text-xs font-semibold leading-5 ${accepted ? "text-ink" : "text-ink-4"}`}
        >
          I have read and accept the terms &amp; conditions
          {open ? "" : " (tap to read)"}
        </span>
      </label>

      {/* Below the acceptance row so ticking it never scrolls out of reach. */}
      {open && (
        <ul className="max-h-56 space-y-2 overflow-y-auto border-t border-ink-8 px-4 py-3">
          {terms.map((term, index) => (
            <li key={`${index}-${term.slice(0, 24)}`} className="flex gap-2.5 text-xs leading-5 text-ink-3">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-ink-4" aria-hidden />
              <span>{term}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
