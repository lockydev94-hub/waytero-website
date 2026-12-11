import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Clock3, FileCheck2, Fuel, Gauge, KeyRound, ShieldCheck } from "lucide-react";
import {
  fetchSelfDriveCars,
  fetchSelfDriveSettings,
} from "@/services/selfDriveService";
import SelfDriveExplorer from "@/components/self-drive/SelfDriveExplorer";
import JsonLd, {
  breadcrumbList,
  faqPageSchema,
  serviceSchema,
  webPageSchema,
} from "@/components/sections/JsonLd";

export const metadata: Metadata = {
  // No "| WayTero" here: the root layout's title template appends it, and a
  // second copy rendered as "… | WayTero | WayTero".
  title: "Self-Drive Car Rental in Bhubaneswar",
  description:
    "Self-drive car rental in Bhubaneswar — 200 km/day included, clear extra-km and hourly rates, ₹5,000 refundable deposit, from ₹2,000/day. Book a 5- or 7-seater, Verna, XL6, Grand Vitara or Thar.",
  keywords: [
    "self drive car rental Bhubaneswar",
    "car rental without driver Bhubaneswar",
    "self drive cars Odisha",
    "Thar rental Bhubaneswar",
  ],
  alternates: { canonical: "/self-drive" },
};

const STEPS = [
  {
    icon: KeyRound,
    title: "Pick your car and dates",
    body: "Choose a car, a pick-up time and a return time. Each 24-hour rental day includes a km allowance (200 km by default); extra km and hours are billed at the car's own rates.",
  },
  {
    icon: FileCheck2,
    title: "Verify your licence",
    body: "Bring a driving licence held for at least a year and a government photo ID. The office verifies them before hand-over.",
  },
  {
    icon: Clock3,
    title: "Joint hand-over",
    body: "We photograph the car together, record the odometer and fuel level, and the rental clock starts at hand-over.",
  },
  {
    icon: ShieldCheck,
    title: "Return and refund",
    body: "Return the car for the same joint inspection. The refundable deposit comes back after any amount owed is settled.",
  },
];

const INCLUDED = [
  "200 km included every rental day",
  "24-hour rental days, clocked from hand-over",
  "Comprehensive insurance as required by law",
  "24×7 roadside assistance from the partner",
  "Sanitised car with a full inspection report",
];

const EXCLUDED = [
  "Fuel — return the car at the same level",
  "Tolls, parking and traffic challans",
  "Damage beyond insurance cover and the excess",
  "Extra km beyond the daily allowance",
  "Late return beyond the booked time",
  "Doorstep delivery, where requested",
];

const FAQS = [
  {
    q: "How is the rent calculated?",
    a: "Per 24-hour day, starting when the car is handed over — not when you booked it. A part day counts as a full day. Each day includes 200 km (or the allowance shown on the car); kilometres beyond that are charged at the car's per-km rate, and extra hours at its hourly rate.",
  },
  {
    q: "Is a security deposit required?",
    a: "Yes. A refundable deposit, ₹5,000 by default, is collected at hand-over against damage, challans, fuel shortfall and late return. It is refunded after the return inspection, less anything owed.",
  },
  {
    q: "What documents do I need?",
    a: "A valid Indian driving licence held for at least one year and a government photo ID (Aadhaar, passport or voter ID). The minimum age is 21. Originals are verified at hand-over and returned.",
  },
  {
    q: "What is the fuel policy?",
    a: "Same-to-same. We record the fuel level at hand-over and you return the car at the same level. A shortfall is charged at actual cost.",
  },
  {
    q: "Can I drive outside Bhubaneswar or Odisha?",
    a: "Yes within Odisha. Travel outside the state needs the partner's written approval before the trip.",
  },
  {
    q: "Can I extend the rental?",
    a: "Extensions depend on availability and must be requested before the return time. An unauthorised extension is charged at the late-return rate.",
  },
];

export default async function SelfDrivePage() {
  const [cars, settings] = await Promise.all([
    fetchSelfDriveCars(),
    fetchSelfDriveSettings(),
  ]);

  const prices = cars.map((c) => Number(c.per_day_price)).filter((n) => n > 0);

  return (
    <>
      {/* Page entity + trail + the FAQs rendered below, so the self-drive hub
          is no longer the only commercial page without structured data. */}
      <JsonLd
        data={webPageSchema({
          name: "Self-Drive Car Rental in Bhubaneswar",
          description:
            "Self-drive car rental in Bhubaneswar with a daily km allowance, published extra-km and hourly rates, and a refundable security deposit.",
          path: "/self-drive",
        })}
      />
      <JsonLd
        data={serviceSchema({
          name: "Self-drive car rental in Bhubaneswar",
          description:
            "Rent a car without a driver in Bhubaneswar — daily km allowance, transparent extra-km rates and a refundable deposit.",
          path: "/self-drive",
          areaName: "Bhubaneswar",
          serviceType: "Self-drive car rental",
          offer:
            prices.length > 0
              ? { lowPrice: Math.min(...prices), offerCount: prices.length }
              : null,
        })}
      />
      <JsonLd data={faqPageSchema(FAQS.map((f) => ({ question: f.q, answer: f.a })))} />
      <JsonLd
        data={breadcrumbList([
          { name: "Home", path: "/" },
          { name: "Self-drive", path: "/self-drive" },
        ])}
      />
      {/* ── Hero ───────────────────────────────────────────────── */}
      <section className="relative overflow-hidden bg-slate-950 pb-16 pt-28 text-white sm:pb-20 sm:pt-32">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_60%_at_50%_0%,rgba(37,99,235,0.35),transparent_70%)]"
        />
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6">
          <div className="max-w-3xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider">
              <Gauge className="h-3.5 w-3.5" /> 200 km included every day
            </span>
            <h1 className="mt-5 text-4xl font-black leading-tight tracking-tight sm:text-5xl">
              Self-drive car rental in Bhubaneswar
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
              Take the wheel. Pay by the day, with 200 km included every day,
              and hand the car back when you are done. Cars from ₹2,000 a day
              with a refundable ₹5,000 deposit.
            </p>
            <div className="mt-7 flex flex-wrap gap-3 text-sm">
              {[
                ["₹2,000", "starting per day"],
                ["200 km", "included per day"],
                ["₹5,000", "refundable deposit"],
                ["21+", "with a valid licence"],
              ].map(([value, label]) => (
                <div
                  key={label}
                  className="rounded-2xl border border-white/15 bg-white/5 px-4 py-3"
                >
                  <div className="text-lg font-extrabold">{value}</div>
                  <div className="text-xs text-slate-300">{label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── Fleet ──────────────────────────────────────────────── */}
      <section className="bg-slate-50 py-14 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">
                Choose your car
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Pick-up and return in Bhubaneswar. Photos are being added by the
                fleet team.
              </p>
            </div>
            <Link
              href="/cabs/prices"
              className="text-sm font-bold text-primary-600 hover:underline"
            >
              Looking for a car with a driver? See cab prices →
            </Link>
          </div>
          <SelfDriveExplorer cars={cars} />
        </div>
      </section>

      {/* ── How it works ───────────────────────────────────────── */}
      <section className="bg-white py-14 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <h2 className="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">
            How self-drive works
          </h2>
          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, index) => (
              <div
                key={step.title}
                className="relative rounded-3xl border border-slate-200 bg-slate-50 p-5"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-600 text-white">
                  <step.icon className="h-5 w-5" />
                </div>
                <div className="mt-4 text-xs font-bold uppercase tracking-wider text-primary-600">
                  Step {index + 1}
                </div>
                <h3 className="mt-1 text-base font-extrabold text-slate-900">
                  {step.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  {step.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── What is included ───────────────────────────────────── */}
      <section className="bg-slate-50 py-14 sm:py-16">
        <div className="mx-auto grid max-w-7xl gap-6 px-4 sm:px-6 lg:grid-cols-2">
          <div className="rounded-3xl border border-emerald-200 bg-emerald-50/60 p-6">
            <h2 className="text-lg font-extrabold text-emerald-900">
              Included in the day rate
            </h2>
            <ul className="mt-4 space-y-2.5">
              {INCLUDED.map((item) => (
                <li key={item} className="flex gap-2 text-sm text-emerald-900">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-3xl border border-amber-200 bg-amber-50/60 p-6">
            <h2 className="text-lg font-extrabold text-amber-900">
              Charged separately
            </h2>
            <ul className="mt-4 space-y-2.5">
              {EXCLUDED.map((item) => (
                <li key={item} className="flex gap-2 text-sm text-amber-900">
                  <Fuel className="mt-0.5 h-4 w-4 shrink-0" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ── Terms ──────────────────────────────────────────────── */}
      {settings?.terms ? (
        <section className="bg-white py-14 sm:py-16">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <h2 className="text-2xl font-black tracking-tight text-slate-900">
              Rental terms
            </h2>
            <div className="mt-4 rounded-3xl border border-slate-200 bg-slate-50 p-6">
              <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-600">
                {settings.terms}
              </pre>
            </div>
          </div>
        </section>
      ) : null}

      {/* ── FAQ ────────────────────────────────────────────────── */}
      <section className="bg-slate-50 py-14 sm:py-16">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <h2 className="text-2xl font-black tracking-tight text-slate-900">
            Self-drive questions
          </h2>
          <div className="mt-6 space-y-3">
            {FAQS.map((item) => (
              <details
                key={item.q}
                className="group rounded-2xl border border-slate-200 bg-white p-5"
              >
                <summary className="cursor-pointer list-none text-sm font-bold text-slate-900">
                  {item.q}
                </summary>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
