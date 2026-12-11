"use client";

// ============================================================
// WAYTERO — SELF-DRIVE BOOKING PANEL
// Prices come from the server (POST /public/self-drive/quote), never from the
// browser's own arithmetic. The customer must be signed in to create a booking.
// ============================================================

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CalendarClock, CheckCircle2, Gauge, ShieldCheck } from "lucide-react";
import { useAdvanceEnabled } from "@/lib/usePaymentConfig";
import {
  createSelfDriveBooking,
  quoteSelfDrive,
  type CreatedSelfDriveBooking,
  type SelfDriveCar,
  type SelfDriveQuote,
} from "@/services/selfDriveService";

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const ACCESS_KEY = "wt_customer_access";

export default function SelfDriveBooking({
  car,
  initialPickup,
  initialReturn,
}: {
  car: SelfDriveCar;
  initialPickup: string;
  initialReturn: string;
}) {
  // The advance line is only truthful while the platform collects advances.
  const advanceEnabled = useAdvanceEnabled();
  const [pickup, setPickup] = useState(initialPickup);
  const [drop, setDrop] = useState(initialReturn);
  const [branch, setBranch] = useState("");
  const [notes, setNotes] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [quote, setQuote] = useState<SelfDriveQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedSelfDriveBooking | null>(null);

  const loadQuote = useCallback(async () => {
    if (!pickup || !drop) return;
    setQuoteError(null);
    try {
      const q = await quoteSelfDrive(car.id, pickup, drop);
      setQuote(q);
    } catch (err: unknown) {
      setQuote(null);
      const detail =
        (err as { response?: { data?: { detail?: string } } })?.response?.data
          ?.detail ?? "Choose a valid pick-up and return time.";
      setQuoteError(detail);
    }
  }, [car.id, pickup, drop]);

  useEffect(() => {
    const timer = setTimeout(loadQuote, 300);
    return () => clearTimeout(timer);
  }, [loadQuote]);

  async function submit() {
    setError(null);
    if (!accepted) {
      setError("Please accept the rental terms.");
      return;
    }
    if (!localStorage.getItem(ACCESS_KEY)) {
      const here = `${window.location.pathname}${window.location.search}`;
      window.location.href = `/login?callbackUrl=${encodeURIComponent(here)}`;
      return;
    }
    setSubmitting(true);
    try {
      const booking = await createSelfDriveBooking({
        car_id: car.id,
        pickup_at: pickup,
        return_at: drop,
        pickup_branch: branch || undefined,
        customer_notes: notes || undefined,
      });
      setCreated(booking);
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: string } } })?.response?.data
          ?.detail ?? "Could not create the booking. Please try again.";
      setError(detail);
    } finally {
      setSubmitting(false);
    }
  }

  if (created) {
    return (
      <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-6">
        <CheckCircle2 className="h-8 w-8 text-emerald-600" />
        <h2 className="mt-3 text-xl font-extrabold text-emerald-950">
          Booking requested
        </h2>
        <p className="mt-1 text-sm text-emerald-900">{created.message}</p>
        <dl className="mt-5 space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-emerald-800">Booking number</dt>
            <dd className="font-bold text-emerald-950">{created.booking_number}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-emerald-800">Rental</dt>
            <dd className="font-bold text-emerald-950">
              {created.days} day{created.days > 1 ? "s" : ""} ·{" "}
              {inr.format(created.rental_amount)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-emerald-800">Km included</dt>
            <dd className="font-bold text-emerald-950">
              {created.included_km_total} km ({created.included_km_per_day}/day)
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-emerald-800">Refundable deposit</dt>
            <dd className="font-bold text-emerald-950">
              {inr.format(created.security_deposit)}
            </dd>
          </div>
          <div className="flex justify-between border-t border-emerald-200 pt-2">
            <dt className="text-emerald-800">Payable at hand-over</dt>
            <dd className="font-extrabold text-emerald-950">
              {inr.format(created.total_payable_at_handover)}
            </dd>
          </div>
        </dl>
        <p className="mt-4 text-xs text-emerald-800">
          Keep your licence and a government photo ID ready for verification.
          The office will call you before hand-over.
        </p>
        <Link
          href="/bookings"
          className="mt-5 inline-flex rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800"
        >
          See my bookings
        </Link>
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-baseline justify-between">
        <div>
          <div className="text-3xl font-black text-slate-900">
            {inr.format(car.per_day_price)}
          </div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            per rental day
          </div>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
          <Gauge className="mr-1 inline h-3.5 w-3.5" /> {car.included_km_per_day} km/day
        </span>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Extra km ₹{car.extra_km_rate}/km · extra hour ₹{car.extra_hour_rate}/hour,
        billed at return.
      </p>

      <div className="mt-5 space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-500">
            Pick-up
          </span>
          <input
            type="datetime-local"
            value={pickup}
            onChange={(e) => setPickup(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-500">
            Return
          </span>
          <input
            type="datetime-local"
            value={drop}
            onChange={(e) => setDrop(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-500">
            Pick-up point (optional)
          </span>
          <input
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            placeholder="Hotel, airport or partner office"
            className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100"
          />
        </label>
      </div>

      <div className="mt-5 rounded-2xl bg-slate-50 p-4 text-sm">
        {quote ? (
          <dl className="space-y-2">
            <div className="flex justify-between">
              <dt className="text-slate-500">
                {quote.days} day{quote.days > 1 ? "s" : ""} ×{" "}
                {inr.format(quote.per_day_price)}
              </dt>
              <dd className="font-bold text-slate-900">
                {inr.format(quote.rental_amount)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">
                Km included ({quote.included_km_per_day}/day)
              </dt>
              <dd className="font-semibold text-slate-700">
                {quote.included_km_total} km
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Refundable deposit</dt>
              <dd className="font-bold text-slate-900">
                {inr.format(quote.security_deposit)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2">
              <dt className="font-semibold text-slate-700">
                Payable at hand-over
              </dt>
              <dd className="text-lg font-extrabold text-slate-900">
                {inr.format(quote.total_payable_at_handover)}
              </dd>
            </div>
            <p className="pt-1 text-xs leading-relaxed text-slate-500">
              {advanceEnabled && quote.advance_percent < 100
                ? `${quote.advance_percent}% advance (${inr.format(
                    quote.advance_amount,
                  )}) confirms the booking; the balance and deposit are collected at hand-over.`
                : "The full rental and the refundable deposit are collected at hand-over."}
            </p>
          </dl>
        ) : (
          <p className="text-xs text-slate-500">
            {quoteError ?? "Pick your dates to see the price."}
          </p>
        )}
      </div>

      <label className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-slate-600">
        <input
          type="checkbox"
          checked={accepted}
          onChange={(e) => setAccepted(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300"
        />
        <span>
          I have a licence held for at least one year, I am 21 or older, and I
          accept the rental terms, fuel policy and deposit rules.
        </span>
      </label>

      {error ? (
        <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        onClick={submit}
        disabled={submitting || !quote}
        className="mt-4 w-full rounded-xl bg-primary-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {submitting ? "Booking…" : "Request booking"}
      </button>

      <div className="mt-4 space-y-2 text-xs text-slate-500">
        <p className="flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5" /> ₹
          {inr.format(car.security_deposit).replace("₹", "")} refundable deposit,
          returned after inspection.
        </p>
        <p className="flex items-center gap-1.5">
          <CalendarClock className="h-3.5 w-3.5" /> The clock starts at hand-over,
          so a late pick-up costs you nothing.
        </p>
        <p className="flex items-center gap-1.5">
          <Gauge className="h-3.5 w-3.5" /> {car.included_km_per_day} km/day included ·
          extra ₹{car.extra_km_rate}/km · extra hour ₹{car.extra_hour_rate}
        </p>
      </div>
    </div>
  );
}
