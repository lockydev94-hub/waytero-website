"use client";

// ============================================================
// WAYTERO — SELF-DRIVE CAR PICKER
// The price is per 24-hour day with a km allowance included; the extra-km and
// extra-hour rates are shown on every car, as is the refundable deposit.
// ============================================================

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Fuel, Gauge, Settings2, Users } from "lucide-react";
import type { SelfDriveCar } from "@/services/selfDriveService";

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

function isoLocal(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultPickup() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return isoLocal(d);
}

function defaultReturn(pickup: string) {
  const d = new Date(pickup);
  d.setDate(d.getDate() + 1);
  return isoLocal(d);
}

export function rentalDays(pickup: string, drop: string) {
  const start = new Date(pickup).getTime();
  const end = new Date(drop).getTime();
  if (!start || !end || end <= start) return 1;
  return Math.max(1, Math.ceil((end - start) / 86_400_000));
}

export default function SelfDriveExplorer({ cars }: { cars: SelfDriveCar[] }) {
  const [pickup, setPickup] = useState(defaultPickup);
  const [drop, setDrop] = useState(() => defaultReturn(defaultPickup()));

  const days = useMemo(() => rentalDays(pickup, drop), [pickup, drop]);
  const invalidRange = new Date(drop).getTime() <= new Date(pickup).getTime();

  return (
    <div id="fleet">
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
              Pick-up
            </span>
            <input
              type="datetime-local"
              value={pickup}
              onChange={(e) => {
                setPickup(e.target.value);
                if (new Date(e.target.value) >= new Date(drop)) {
                  setDrop(defaultReturn(e.target.value));
                }
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
              Return
            </span>
            <input
              type="datetime-local"
              value={drop}
              onChange={(e) => setDrop(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100"
            />
          </label>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          {invalidRange ? (
            <span className="text-red-600">
              Return must be after pick-up.
            </span>
          ) : (
            <>
              <strong className="text-slate-700">{days} rental day{days > 1 ? "s" : ""}</strong>{" "}
              · each day is 24 hours from hand-over and includes the car's km
              allowance · extra km and hours are billed at the car's rates ·
              refundable deposit
            </>
          )}
        </p>
      </div>

      <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {cars.map((car) => {
          const total = car.per_day_price * days;
          const query = `?pickup=${encodeURIComponent(pickup)}&return=${encodeURIComponent(drop)}`;
          return (
            <article
              key={car.id}
              className="group flex flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg"
            >
              <div className="relative aspect-[16/10] bg-slate-100">
                {car.image_url ? (
                  <Image
                    src={car.image_url}
                    alt={car.name}
                    fill
                    sizes="(max-width: 768px) 100vw, 33vw"
                    className="object-cover transition duration-500 group-hover:scale-[1.03]"
                  />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-400">
                    <span className="text-5xl">🚗</span>
                    <span className="text-xs font-semibold uppercase tracking-wider">
                      Photo coming soon
                    </span>
                  </div>
                )}
                <span className="absolute left-3 top-3 rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-slate-800 shadow-sm">
                  {inr.format(car.per_day_price)}/day
                </span>
                {car.is_featured ? (
                  <span className="absolute right-3 top-3 rounded-full bg-primary-600 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-white">
                    Popular
                  </span>
                ) : null}
              </div>

              <div className="flex flex-1 flex-col p-5">
                <h3 className="text-lg font-extrabold text-slate-900">{car.name}</h3>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-slate-500">
                  {car.seating_capacity ? (
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5" /> {car.seating_capacity} seats
                    </span>
                  ) : null}
                  <span className="inline-flex items-center gap-1">
                    <Settings2 className="h-3.5 w-3.5" />
                    {car.transmission === "AUTOMATIC" ? "Automatic" : "Manual"}
                  </span>
                  {car.fuel_type ? (
                    <span className="inline-flex items-center gap-1">
                      <Fuel className="h-3.5 w-3.5" /> {car.fuel_type}
                    </span>
                  ) : null}
                  <span className="inline-flex items-center gap-1">
                    <Gauge className="h-3.5 w-3.5" /> {car.included_km_per_day} km/day
                  </span>
                </div>

                <div className="mt-4 rounded-2xl bg-slate-50 p-3 text-sm">
                  <div className="flex items-baseline justify-between">
                    <span className="text-slate-500">
                      {days} day{days > 1 ? "s" : ""} rental
                    </span>
                    <strong className="text-slate-900">{inr.format(total)}</strong>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between text-xs">
                    <span className="text-slate-500">Refundable deposit</span>
                    <span className="text-slate-700">
                      {inr.format(car.security_deposit)}
                    </span>
                  </div>
                  <div className="mt-1 border-t border-slate-200 pt-1 text-xs text-slate-500">
                    {car.included_km_per_day} km/day included · extra{" "}
                    {inr.format(car.extra_km_rate)}/km · {inr.format(car.extra_hour_rate)}/hour
                  </div>
                </div>

                <Link
                  href={`/self-drive/cars/${car.slug}${query}`}
                  className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-primary-700"
                >
                  Book this car <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </article>
          );
        })}
      </div>

      {cars.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
          The self-drive fleet is being added. Call us and we will arrange a car.
        </div>
      ) : null}
    </div>
  );
}
