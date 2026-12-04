import Link from "next/link";
import {
  ArrowRight,
  Briefcase,
  BusFront,
  Caravan,
  CarFront,
  Check,
  ShieldCheck,
  Star,
  Users,
} from "lucide-react";
import {
  Container,
  MotionStagger,
  MotionStaggerItem,
  Section,
} from "@/components/ui";
import { cabArtAsset, cabModelPhoto } from "@/lib/cabArt";
import {
  categoryLabel,
  type HomepageFleet,
  type HomepageFleetCar,
} from "@/lib/cabFleet";
import { inr } from "@/lib/cabPrices";
import type { BandTone } from "@/types/cms";

const RENTAL_LABEL: Record<string, string> = {
  LOCAL: "Local",
  OUTSTATION: "Outstation",
  DAILY: "Cab rent",
};

/** Deep link into the results page with the same filters a car's own page
 *  sends: city, rate class and the exact model. `model_id` is what narrows
 *  the list to this car; the trip type follows whichever product the cheapest
 *  package is sold as. */
function bookHref(car: HomepageFleetCar, cityId: number, cityName: string) {
  const rental =
    (["LOCAL", "OUTSTATION", "DAILY"] as const).find((type) =>
      car.cls.packages.some((p) => p.rental_type === type),
    ) ?? "LOCAL";
  const query = new URLSearchParams({
    city_id: String(cityId),
    category_id: String(car.cls.vehicle_category_id),
    model_id: String(car.model.id),
    trip_type: rental,
    pickup: cityName,
  });
  return `/cabs/results?${query.toString()}`;
}

function inclusion(car: HomepageFleetCar): string {
  const { included_hours, included_km } = car.package;
  const hours = Number(included_hours);
  const km = Number(included_km);
  if (hours > 0 && km > 0) return `${hours}h / ${km} km included`;
  if (km > 0) return `${km} km included`;
  if (hours > 0) return `${hours}h included`;
  return "Package details at checkout";
}

/**
 * CabFleetSection — "Pick your cab" band under Choose Your Ride Type.
 *
 * One card per real car in the published city card, not per rate class: the
 * name, seats, luggage, inclusion and price all come from the same rate card
 * the results page and checkout quote from. "Book" deep-links into
 * /cabs/results with model_id (so the results page opens on exactly this car,
 * filters and all); "Details" opens the car's own /cabs/cars/{slug} page.
 *
 * Photo priority: the admin's uploaded model image, then a bundled
 * model-specific studio photo, then a body-type render, then the category
 * glyph — so a car never shows an empty tile.
 */
export default function CabFleetSection({
  fleet,
  bg = "white",
}: {
  fleet: HomepageFleet;
  bg?: BandTone;
}) {
  if (fleet.cars.length === 0) return null;

  return (
    <Section
      bg={bg}
      pad="none"
      id="cab-fleet"
      className="pt-2 pb-10 lg:pb-14"
    >
      <Container size="wide">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between lg:mb-6">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-primary-700">
              {fleet.cityName} fleet · live rate card
            </p>
            <h2 className="mt-1.5 text-[21px] font-extrabold leading-[1.2] tracking-[-0.02em] text-ink sm:text-[25px] lg:text-[28px]">
              Pick your cab, see the fare before you book
            </h2>
            <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-ink-3 sm:text-sm">
              Every car below is bookable today, with its published package,
              seating and luggage. Book opens the live results for this exact
              cab; Details shows its full fare table.
            </p>
          </div>
          <Link
            href="/cabs/cars"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-ink-7 bg-white px-4 py-2 text-xs font-bold text-ink transition-colors hover:border-primary-300 hover:text-primary-700"
          >
            View all cabs <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <MotionStagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {fleet.cars.map((car) => {
            const image =
              car.model.image_url ??
              cabModelPhoto(car.model.slug) ??
              car.cls.image_url;
            const art = cabArtAsset(car.cls.category_name);
            const category = categoryLabel(car.cls.category_name);
            const rental = RENTAL_LABEL[car.package.rental_type] ?? "Package";
            const Glyph = /bus/i.test(car.cls.category_name)
              ? BusFront
              : /tempo|traveller|van/i.test(car.cls.category_name)
                ? Caravan
                : CarFront;

            return (
              <MotionStaggerItem key={car.model.id} className="h-full">
                <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-ink-7/80 bg-white shadow-[0_2px_12px_rgba(11,27,59,0.05)] transition-all duration-300 ease-[var(--ease-wt)] hover:-translate-y-1 hover:border-primary-200 hover:shadow-wt-xl">
                  <div className="relative aspect-[16/9] overflow-hidden bg-[radial-gradient(120%_120%_at_20%_0%,#F4F8FF_0%,#FFFFFF_55%,#FDF3E9_100%)]">
                    {image ? (
                      <img
                        src={image}
                        alt={`${car.model.name} cab`}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                      />
                    ) : art ? (
                      <img
                        src={art}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-contain px-5 py-3 transition-transform duration-500 group-hover:scale-[1.04]"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center">
                        <Glyph
                          className="h-16 w-16 text-primary-300"
                          strokeWidth={1.2}
                          aria-hidden
                        />
                      </div>
                    )}

                    <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-primary-700 shadow-sm backdrop-blur">
                      {category}
                    </span>
                    {car.model.is_featured && (
                      <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-accent-500 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white shadow-wt-accent">
                        <Star className="h-3 w-3 fill-white" /> Popular
                      </span>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col p-4">
                    <h3 className="text-[17px] font-extrabold leading-snug text-ink">
                      {car.model.name}
                    </h3>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
                      {car.model.seating_capacity != null && (
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5 text-ink-4" />
                          {car.model.seating_capacity} seats
                        </span>
                      )}
                      {car.model.luggage_capacity != null && (
                        <span className="inline-flex items-center gap-1">
                          <Briefcase className="h-3.5 w-3.5 text-ink-4" />
                          {car.model.luggage_capacity} bags
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-success-700">
                        <ShieldCheck className="h-3.5 w-3.5" /> Driver included
                      </span>
                    </div>

                    <p className="mt-2.5 rounded-lg bg-ink-9 px-2.5 py-1.5 text-[11.5px] font-semibold text-ink-2">
                      {rental} · {inclusion(car)}
                    </p>

                    {car.model.features.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {car.model.features.slice(0, 2).map((feature) => (
                          <span
                            key={feature}
                            className="inline-flex items-center gap-1 rounded-md border border-ink-7 bg-white px-2 py-0.5 text-[10.5px] font-medium text-ink-3"
                          >
                            <Check className="h-3 w-3 text-success-600" />
                            {feature}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="mt-auto flex items-end justify-between gap-3 border-t border-ink-7 pt-3.5">
                      <div>
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-ink-4">
                          From
                        </span>
                        <span className="text-xl font-extrabold leading-none text-primary-700">
                          {inr(car.from)}
                        </span>
                        <span className="ml-1 text-[10.5px] text-ink-4">
                          / package
                        </span>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <Link
                          href={`/cabs/cars/${car.model.slug}`}
                          className="inline-flex h-9 items-center rounded-lg border border-ink-7 bg-white px-3 text-xs font-bold text-ink transition-colors hover:border-primary-300 hover:text-primary-700"
                        >
                          Details
                        </Link>
                        <Link
                          href={bookHref(car, fleet.cityId, fleet.cityName)}
                          className="inline-flex h-9 items-center gap-1 rounded-lg bg-ink px-3.5 text-xs font-bold text-white transition-colors hover:bg-ink-2"
                        >
                          Book <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </div>
                  </div>
                </article>
              </MotionStaggerItem>
            );
          })}
        </MotionStagger>

        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11.5px] text-ink-3">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-success-600" />
            Verified drivers on every booking
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5 text-success-600" />
            Published rate card — no call-for-price
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5 text-success-600" />
            Extra hours and kilometres shown before checkout
          </span>
        </div>
      </Container>
    </Section>
  );
}
