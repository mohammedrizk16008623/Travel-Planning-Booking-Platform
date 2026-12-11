"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { CABIN_ZONES, type CabinId } from "@/components/scene/cabinShape";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import { money, plural } from "../format";
import type { CabinClass, FlightBookingDetail, FlightDetails, PassengerCounts } from "../types";
import { ui } from "../ui";
import type { PlaneLink } from "./CabinPlane";
import { DriftingClouds, Rolling } from "./motion";

const CabinPlane = dynamic(() => import("./CabinPlane"), { ssr: false });

const MAX_PASSENGERS = 9;
/** Matches the backend's flights adapter: an infant on a lap pays 10% of the seat. */
const INFANT_SHARE = 0.1;

const ID_OF: Record<CabinClass, CabinId> = {
  Economy: "economy",
  "Premium Economy": "premium_economy",
  Business: "business",
  First: "first",
};
const CLASS_OF = Object.fromEntries(Object.entries(ID_OF).map(([k, v]) => [v, k])) as Record<CabinId, CabinClass>;
const NOSE_TO_TAIL: CabinClass[] = ["First", "Business", "Premium Economy", "Economy"];

/**
 * FLT-22: choose the cabin of each leg on a 3D airliner with its roof off,
 * say who travels, then hold the seats for 10 minutes
 * (POST /api/flight-bookings/hold). The radio cards under the plane are the
 * same choice for keyboards and screen readers. The backend checks every
 * rule again; these checks only save a round trip.
 */
export function StartBooking({
  legs,
  initialCabins,
  initialCounts,
}: {
  legs: FlightDetails[];
  initialCabins: (CabinClass | null)[];
  initialCounts: PassengerCounts;
}) {
  const router = useRouter();
  const [cabins, setCabins] = useState<(CabinClass | null)[]>(
    legs.map((leg, i) => {
      const wanted = leg.cabins.find((c) => c.cabinClass === initialCabins[i] && c.availableSeats > 0);
      return wanted?.cabinClass ?? leg.cabins.find((c) => c.availableSeats > 0)?.cabinClass ?? null;
    }),
  );
  const [active, setActive] = useState(0);
  const [hover, setHover] = useState<CabinId | null>(null);
  const [counts, setCounts] = useState<PassengerCounts>(initialCounts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const leg = legs[active];
  const currency = legs[0]?.currency ?? "EGP";
  const total = counts.adults + counts.children + counts.infants;
  const seats = counts.adults + counts.children;
  const problems = [
    total > MAX_PASSENGERS && `At most ${MAX_PASSENGERS} people can travel on one booking.`,
    counts.infants > counts.adults && "Each infant travels on the lap of a different adult.",
    ...legs.map((l, i) => {
      const cabin = l.cabins.find((c) => c.cabinClass === cabins[i]);
      if (!cabin) return `Choose a cabin for flight ${l.flightNumber}.`;
      return cabin.availableSeats < seats && `Only ${plural(cabin.availableSeats, "seat")} left in ${cabin.cabinClass} on ${l.flightNumber}.`;
    }),
  ].filter((p): p is string => typeof p === "string");

  const lines = legs.map((l, i) => {
    const price = l.cabins.find((c) => c.cabinClass === cabins[i])?.price ?? 0;
    return { leg: l, cabin: cabins[i], amount: price * seats + price * INFANT_SHARE * counts.infants };
  });
  const estimate = lines.reduce((sum, line) => sum + line.amount, 0);

  const choose = (index: number, cabin: CabinClass) => setCabins((list) => list.map((c, j) => (j === index ? cabin : c)));

  // The 3D plane reads and calls through one ref, so it never re-renders
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const link = useRef<PlaneLink>({
    chosen: ID_OF[cabins[0] ?? "Economy"],
    hover: null,
    offered: [],
    facing: 1,
    labels: {},
    onPick: () => {},
    onHover: () => {},
  });
  const offered = leg.cabins.filter((c) => c.availableSeats > 0).map((c) => ID_OF[c.cabinClass]);
  useEffect(() => {
    Object.assign(link.current, {
      chosen: ID_OF[cabins[active] ?? "Economy"],
      hover,
      offered,
      facing: active === 0 ? 1 : -1,
      onPick: (id: CabinId) => !busy && choose(active, CLASS_OF[id]),
      onHover: (id: CabinId | null) => setHover(id),
    });
  });

  // Draw the plane only while the window is on screen
  const [near, setNear] = useState(false);
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const coming = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "40% 0px" });
    const inView = new IntersectionObserver(([e]) => setSeen(e.isIntersecting));
    coming.observe(el);
    inView.observe(el);
    return () => {
      coming.disconnect();
      inView.disconnect();
    };
  }, []);

  async function hold() {
    if (problems.length || busy) return;
    setBusy(true);
    setError(null);
    try {
      const booking = await api<FlightBookingDetail>("/flight-bookings/hold", {
        method: "POST",
        body: {
          segments: legs.map((l, i) => ({ flightId: l.id, cabinClass: cabins[i] })),
          passengers: counts,
        },
      });
      router.push(`/flight-bookings/${booking.id}/passengers`);
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  const sorted = [...leg.cabins].sort((a, b) => NOSE_TO_TAIL.indexOf(a.cabinClass) - NOSE_TO_TAIL.indexOf(b.cabinClass));

  return (
    <div className="space-y-8">
      <section ref={frame} className="sky-window rise-in h-[26rem] sm:h-[32rem] lg:h-[36rem]" aria-label="Choose your cabin on the plane">
        <DriftingClouds />
        <div ref={host} className="absolute inset-0 touch-pan-y select-none">
          {near && <CabinPlane link={link} host={host} paused={!seen} />}
        </div>

        {/* Class names over the plane, placed by CabinPlane every frame */}
        {CABIN_ZONES.map((zone) => {
          const cabin = leg.cabins.find((c) => ID_OF[c.cabinClass] === zone.id);
          const open = !!cabin && cabin.availableSeats > 0;
          const on = cabins[active] === CLASS_OF[zone.id];
          return (
            <div
              key={zone.id}
              aria-hidden
              className="cabin-tag"
              ref={(el) => {
                link.current.labels[zone.id] = el;
              }}
            >
              <span className="cabin-tag-line" />
              <span className="cabin-tag-dot" />
              <button
                type="button"
                tabIndex={-1}
                disabled={!open || busy}
                data-on={on || hover === zone.id ? "" : undefined}
                onClick={() => open && choose(active, CLASS_OF[zone.id])}
                onPointerEnter={() => open && setHover(zone.id)}
                onPointerLeave={() => setHover(null)}
                className={`cabin-tag-label border-[1.5px] text-left ${
                  on
                    ? "border-navy bg-navy px-2.5 py-1 text-cream-light shadow-[0.2rem_0.2rem_0_var(--color-magenta)]"
                    : open
                      ? "border-navy bg-cream-light px-2.5 py-1 text-navy"
                      : "border-navy/30 bg-cream/60 px-2 py-0.5 text-navy/45"
                }`}
              >
                <span className={`block font-display font-extrabold italic leading-tight ${open ? "text-sm" : "text-xs"}`}>{zone.label}</span>
                {open && cabin && <span className="block text-[0.65rem] font-bold uppercase tracking-[0.12em] opacity-75">{money(cabin.price, cabin.currency)}</span>}
                {cabin && !open && <span className="block text-[0.6rem] font-bold uppercase tracking-[0.12em]">Sold out</span>}
              </button>
            </div>
          );
        })}

        {legs.length > 1 && (
          <div className="absolute left-3 top-3 z-10 flex gap-2 sm:left-5 sm:top-5" role="tablist" aria-label="Flight">
            {legs.map((l, i) => (
              <button
                key={l.id}
                type="button"
                role="tab"
                aria-selected={active === i}
                onClick={() => setActive(i)}
                className={`-skew-x-6 border-[1.5px] border-navy px-3 py-1.5 font-display text-xs font-extrabold italic uppercase tracking-wide transition ${
                  active === i ? "bg-navy text-cream-light shadow-[0.2rem_0.2rem_0_var(--color-magenta)]" : "bg-cream-light/90 text-navy hover:bg-cream-light"
                }`}
              >
                <span className="inline-block skew-x-6">
                  {i === 0 ? "Out" : "Back"} · {l.departureAirport.iata} → {l.arrivalAirport.iata}
                </span>
              </button>
            ))}
          </div>
        )}
        <p className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[16rem] font-display text-sm font-bold italic text-cream-light [text-shadow:1.5px_1.5px_0_var(--color-navy)] sm:bottom-5 sm:left-5">
          {offered.length ? "Tap a cabin on the plane, or pick one below." : "This flight has no seats on sale."}
        </p>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <fieldset className="panel rise-in p-5" style={{ ["--delay" as string]: "0.1s" }}>
            <legend className="sr-only">Cabin for {leg.flightNumber}</legend>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className={ui.label}>
                {active === 0 ? "Outbound" : "Return"} · {leg.airline.name} {leg.flightNumber}
              </p>
              {legs.length > 1 && (
                <button type="button" className={ui.link} onClick={() => setActive(active ? 0 : 1)}>
                  {active ? "Back to the outbound" : "Now the return"} →
                </button>
              )}
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {sorted.map((cabin) => {
                const chosen = cabins[active] === cabin.cabinClass;
                const soldOut = cabin.availableSeats === 0;
                const lit = hover === ID_OF[cabin.cabinClass];
                const fill = cabin.totalSeats ? Math.round(((cabin.totalSeats - cabin.availableSeats) / cabin.totalSeats) * 100) : 0;
                return (
                  <label
                    key={cabin.id}
                    onPointerEnter={() => !soldOut && setHover(ID_OF[cabin.cabinClass])}
                    onPointerLeave={() => setHover(null)}
                    className={`group flex cursor-pointer flex-col gap-2 border-[1.5px] p-4 transition-[box-shadow,translate,border-color] duration-200 ${
                      chosen
                        ? "-translate-x-0.5 -translate-y-0.5 border-navy bg-cream shadow-[0.3rem_0.3rem_0_var(--color-magenta)]"
                        : lit
                          ? "border-navy bg-cream-light shadow-[0.2rem_0.2rem_0_var(--color-navy)]"
                          : "border-navy/25 bg-cream-light hover:border-navy"
                    } ${soldOut ? "cursor-not-allowed opacity-50" : ""}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-display text-lg font-extrabold italic text-navy">
                        <input
                          type="radio"
                          name={`cabin-${active}`}
                          className={ui.check}
                          checked={chosen}
                          disabled={soldOut || busy}
                          onChange={() => choose(active, cabin.cabinClass)}
                        />
                        {cabin.cabinClass}
                      </span>
                      <span className="font-display font-bold text-navy">{money(cabin.price, cabin.currency)}</span>
                    </span>
                    <span className="meter" title={`${fill}% booked`}>
                      <i style={{ ["--fill" as string]: `${fill}%` }} />
                    </span>
                    <span className="text-xs text-navy/70">
                      {soldOut ? "Sold out" : `${plural(cabin.availableSeats, "seat")} left`} · {plural(cabin.freeBaggageAllowance, "bag")} up to{" "}
                      {cabin.maxWeightPerBagKg} kg included
                    </span>
                  </label>
                );
              })}
              {leg.cabins.length === 0 && <p className={ui.muted}>This flight has no cabins on sale yet.</p>}
            </div>
          </fieldset>

          <fieldset className="panel rise-in p-5" style={{ ["--delay" as string]: "0.2s" }}>
            <legend className="sr-only">Travellers</legend>
            <p className={ui.label}>Who is travelling</p>
            <div className="mt-4 grid gap-5 sm:grid-cols-3">
              <Counter label="Adults" hint="12 and over" value={counts.adults} min={1} disabled={busy} onChange={(adults) => setCounts((c) => ({ ...c, adults }))} />
              <Counter label="Children" hint="2 to 11" value={counts.children} min={0} disabled={busy} onChange={(children) => setCounts((c) => ({ ...c, children }))} />
              <Counter label="Infants" hint="Under 2, on a lap" value={counts.infants} min={0} disabled={busy} onChange={(infants) => setCounts((c) => ({ ...c, infants }))} />
            </div>
            <SeatRow counts={counts} />
          </fieldset>
        </div>

        <aside className="stub rise-in p-5 lg:sticky lg:top-24" style={{ ["--delay" as string]: "0.3s" }} aria-label="Fare estimate">
          <p className={ui.label}>Fare estimate</p>
          <Rolling text={money(estimate, currency)} className="mt-2 block font-display text-[2rem] font-extrabold italic tracking-[-0.03em] text-navy" />
          <ul className="mt-3 space-y-1.5 text-sm text-navy">
            {lines.map(({ leg: l, cabin, amount }) => (
              <li key={l.id} className="flex justify-between gap-3">
                <span>
                  <span className="font-semibold">{l.flightNumber}</span> · {cabin ?? "no cabin"}
                </span>
                <span className="whitespace-nowrap tabular-nums">{money(amount, l.currency)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-navy/60">
            {plural(seats, "seat")}
            {counts.infants ? ` and ${plural(counts.infants, "infant")} at 10%` : ""}. Extra bags come next; the airline sets the final total.
          </p>
          <div className="stub-tear" aria-hidden />
          {problems.length > 0 && (
            <ul className="mb-3 space-y-1 text-sm font-semibold text-magenta-deep">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {error && (
            <p role="alert" className={`${ui.error} mb-3`}>
              {error}
            </p>
          )}
          <button type="button" className={`${ui.primary} w-full justify-center`} disabled={busy || problems.length > 0} onClick={hold}>
            <span>{busy ? "Holding seats…" : "Hold my seats"}</span>
          </button>
          <p className="mt-3 text-xs text-navy/60">We keep the seats for 10 minutes while you add the passengers and pay.</p>
        </aside>
      </div>
    </div>
  );
}

/** One seat per adult and child, filling in as the counts change; infants ride on a lap */
function SeatRow({ counts }: { counts: PassengerCounts }) {
  const seats = [...Array(counts.adults).fill("adult"), ...Array(counts.children).fill("child")] as ("adult" | "child")[];
  return (
    <div className="mt-6 flex flex-wrap items-end gap-2 border-t border-navy/15 pt-5" aria-hidden>
      {seats.map((kind, i) => (
        <span key={`${kind}-${i}`} className="pop-in relative" style={{ ["--delay" as string]: `${i * 0.03}s` }}>
          <svg viewBox="0 0 40 44" className="h-11 w-10">
            <path
              d="M9 4h22a3 3 0 0 1 3 3v22H6V7a3 3 0 0 1 3-3Z"
              className={kind === "adult" ? "fill-navy" : "fill-cream"}
              stroke="var(--color-navy)"
              strokeWidth="2.5"
            />
            <path d="M3 28h34v6a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-6Z" className="fill-cream-light" stroke="var(--color-navy)" strokeWidth="2.5" />
            <path d="M8 37v5M32 37v5" stroke="var(--color-navy)" strokeWidth="2.5" />
          </svg>
          {kind === "adult" && i < counts.infants && (
            <span className="pop-in absolute -right-1 -top-1 grid size-5 place-items-center rounded-full border-[1.5px] border-navy bg-cream-light text-[0.6rem] font-extrabold text-navy" title="Infant on this lap">
              +1
            </span>
          )}
        </span>
      ))}
      <span className="ml-1 pb-1 text-xs text-navy/60">
        {plural(seats.length, "seat")}
        {counts.infants ? `, ${plural(counts.infants, "lap infant")}` : ""}
      </span>
    </div>
  );
}

export function Counter({ label, hint, value, min, disabled, onChange }: { label: string; hint: string; value: number; min: number; disabled: boolean; onChange: (v: number) => void }) {
  return (
    <div>
      <p className="font-display font-bold italic text-navy">{label}</p>
      <p className="text-xs text-navy/60">{hint}</p>
      <div className="mt-2 inline-flex items-center border-[1.5px] border-navy bg-cream-light shadow-[0.18rem_0.18rem_0_var(--color-navy)]">
        <button
          type="button"
          className="grid size-10 place-items-center text-lg font-bold text-navy transition hover:bg-cream active:scale-90 disabled:opacity-40"
          disabled={disabled || value <= min}
          onClick={() => onChange(value - 1)}
          aria-label={`Fewer ${label.toLowerCase()}`}
        >
          −
        </button>
        <Rolling text={String(value)} className="inline-block w-10 text-center font-display text-xl font-extrabold italic text-navy" />
        <button
          type="button"
          className="grid size-10 place-items-center text-lg font-bold text-navy transition hover:bg-cream active:scale-90 disabled:opacity-40"
          disabled={disabled || value >= MAX_PASSENGERS}
          onClick={() => onChange(value + 1)}
          aria-label={`More ${label.toLowerCase()}`}
        >
          +
        </button>
      </div>
    </div>
  );
}
