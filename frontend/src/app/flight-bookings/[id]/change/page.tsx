import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";

import "@/features/flight-bookings/components/poster2d.css";
import { ChangeFlightOption } from "@/features/flight-bookings/components/ChangeFlight";
import { Empty, ErrorNote, Loading, Pager, SegmentCard } from "@/features/flight-bookings/components/parts";
import { changeQuote } from "@/features/flight-bookings/change-quote";
import { durationBetween, localDay, money, splitLocal, travellers } from "@/features/flight-bookings/format";
import { changeableLegs, loadBooking, todayIso } from "@/features/flight-bookings/server";
import type { ChangeLeg, PageMeta, SearchFlight } from "@/features/flight-bookings/types";
import { pageFromQuery } from "@/features/platform/pagination";
import { ui } from "@/features/flight-bookings/ui";
import { errorMessage } from "@/features/platform/errors";
import { serverApi } from "@/features/platform/server";

export const metadata = { title: "Change flight" };

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

/**
 * FLT-27 (optional): pick another flight of the same airline on the same
 * route, for one leg of a Confirmed booking. Flights come from the flight
 * search (FLT-11) for the booking's own passengers.
 */
export default function ChangeFlightPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading label="Finding other flights" />}>
        <ChangeFlight params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** "2027-01-04" moved by n days */
function shiftDay(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

async function ChangeFlight({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { id } = await params;
  const query = await searchParams;
  const result = await loadBooking(id, "/change");
  if ("error" in result) return <ErrorNote message={result.error} back={{ href: "/flight-bookings", label: "Back to my flights" }} />;
  const { booking } = result;
  const back = { href: `/flight-bookings/${booking.id}`, label: "Back to the booking" };

  const leg: ChangeLeg = first(query.leg) === "return" && booking.segments.length === 2 ? "return" : "outbound";
  const index = leg === "return" ? 1 : 0;
  const current = booking.segments[index];

  if (booking.status !== "Confirmed") {
    return <ErrorNote message={`Only a Confirmed booking can be changed; this one is ${booking.status}.`} back={back} />;
  }
  if (!changeableLegs(booking).includes(leg)) {
    return <ErrorNote message={`Flight ${current.flightNumber} has departed or leaves too soon to be changed.`} back={back} />;
  }
  const pending = booking.pendingChange;

  const requested = first(query.date) ?? "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : current.departureLocal.date;
  const today = todayIso();
  const counts = booking.passengerCounts;
  const seats = counts.adults + counts.children;
  const search = new URLSearchParams({
    departureAirport: current.origin.iata,
    arrivalAirport: current.destination.iata,
    departureDate: date,
    adults: String(counts.adults),
    children: String(counts.children),
    infants: String(counts.infants),
    sortBy: "departureTime",
    airlineId: current.airline.id,
    page: String(pageFromQuery(query.page)),
  });

  let flights: SearchFlight[] = [];
  let meta: PageMeta | undefined;
  let searchError: string | null = null;
  try {
    const found = await serverApi<{ items: SearchFlight[]; page: number; total: number; pageSize: number; totalPages: number }>(
      `/flights/search?${search.toString()}`,
    );
    flights = found.items;
    meta = { page: found.page, pageSize: found.pageSize, totalItems: found.total, totalPages: found.totalPages };
  } catch (error) {
    searchError = errorMessage(error);
  }

  // What was paid for this leg, and the extra bags the change carries over
  const paid = booking.price.segments[index];
  const paidTotal = paid.fareTotal + paid.baggageTotal;

  const other = booking.segments[index === 0 ? 1 : 0];
  const href = (day: string) => `/flight-bookings/${booking.id}/change?leg=${leg}&date=${day}`;

  return (
    <div className="space-y-8">
      <Link href={back.href} className={ui.ghost}>
        {back.label}
      </Link>

      <header className="dossier-sheet rise-in">
        <div aria-hidden className="ribbon-airmail border-b-[1.5px] border-navy" />
        <div className="grid gap-5 p-5 sm:p-7 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          <div className="space-y-2">
            <p className={ui.kicker}>Booking {booking.bookingReference}</p>
            <h1 className={ui.title}>Change your {leg === "return" ? "return" : booking.segments.length === 2 ? "outbound" : ""} flight</h1>
            <p className={ui.muted}>
              Another {current.airline.name} flight from {current.origin.city ?? current.origin.iata} to {current.destination.city ?? current.destination.iata}, for the same{" "}
              {travellers(counts)}. No change fee: a cheaper flight is refunded to your card, and for a dearer one you pay the difference.
            </p>
            {booking.segments.length === 2 && (
              <nav aria-label="Which flight" className="flex flex-wrap gap-2 pt-2">
                {(["outbound", "return"] as const).map((name) => (
                  <Link key={name} href={`/flight-bookings/${booking.id}/change?leg=${name}`} className={name === leg ? ui.active : ui.secondary} aria-current={name === leg ? "page" : undefined}>
                    {name === "outbound" ? "Outbound" : "Return"}
                  </Link>
                ))}
              </nav>
            )}
          </div>
          <Image src="/art/flights/passport.webp" alt="" width={560} height={560} className="hidden h-28 w-auto -rotate-3 md:block" />
        </div>
      </header>

      {pending && (
        <div role="status" className={`${ui.note} flex flex-wrap items-center justify-between gap-3`}>
          <p>
            The move from {pending.replaces} to {pending.newFlight.flightNumber} is waiting for {money(pending.amountDue, pending.currency)}. Choosing another flight here replaces it.
          </p>
          <Link href={`/flight-bookings/${booking.id}/change/pay`} className={ui.secondary}>
            Pay the difference
          </Link>
        </div>
      )}

      <section className="space-y-3" aria-labelledby="now-title">
        <h2 id="now-title" className={ui.subtitle}>
          Booked now
        </h2>
        <SegmentCard segment={current} label={leg === "return" ? "Return" : "Outbound"} extra={<p className="mt-4 text-xs tabular-nums text-navy/70">Paid {money(paidTotal, booking.price.currency)} for this flight</p>} />
      </section>

      <section className="space-y-4" aria-labelledby="options-title">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b-[1.5px] border-navy pb-3">
          <h2 id="options-title" className={ui.subtitle}>
            Flights on {localDay(date)}
          </h2>
          <form action={`/flight-bookings/${booking.id}/change`} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="leg" value={leg} />
            <label className="text-xs font-bold uppercase tracking-[0.12em] text-navy/70">
              Day
              <input type="date" name="date" defaultValue={date} min={today} className="mt-1 block border-0 border-b-[1.5px] border-navy/25 bg-transparent px-0 py-1 font-display text-base font-semibold normal-case tracking-normal text-navy focus:border-navy" />
            </label>
            <button type="submit" className={ui.secondary}>
              Show flights
            </button>
          </form>
        </div>
        <div className="flex justify-between gap-3">
          {shiftDay(date, -1) >= today ? (
            <Link href={href(shiftDay(date, -1))} className={ui.link}>
              ← {localDay(shiftDay(date, -1))}
            </Link>
          ) : (
            <span />
          )}
          <Link href={href(shiftDay(date, 1))} className={ui.link}>
            {localDay(shiftDay(date, 1))} →
          </Link>
        </div>

        {searchError && <p role="alert" className={ui.error}>{searchError}</p>}

        {meta && meta.page > 1 && flights.length === 0 && (
          <Link href={href(date)} className={ui.link}>No flights on this page. Return to the first page</Link>
        )}
        {meta?.page === 1 && flights.length === 0 && (
          <Empty title={`No other ${current.airline.name} flights that day`}>
            <p className={ui.muted}>Try the next or previous day. Only flights of the same airline between the same airports can replace this one.</p>
          </Empty>
        )}

        <ul className="space-y-4">
          {flights.map((flight) => {
            const dep = splitLocal(flight.departureTimeLocal);
            const arr = splitLocal(flight.arrivalTimeLocal);
            // A round trip must still come back after the outbound flight lands
            const clash =
              booking.segments.length === 2 &&
              (index === 0
                ? new Date(flight.arrivalTimeUtc).getTime() >= new Date(other.departureTime).getTime()
                : new Date(flight.departureTimeUtc).getTime() <= new Date(other.arrivalTime).getTime());
            return (
              <li key={flight.id} className="coupon">
                <div className="coupon-stub flex flex-col justify-between gap-2">
                  <div>
                    <p className="font-display text-xl font-extrabold italic leading-tight tracking-[-0.03em] text-navy">{flight.flightNumber}</p>
                    <p className="mt-0.5 text-sm font-semibold text-navy/80">{flight.airline.name}</p>
                  </div>
                  <p className="border-t border-navy/20 pt-2 text-sm tabular-nums text-navy">
                    {dep.time} → {arr.time}
                    {arr.date !== dep.date && <span className="ml-1 text-xs font-bold text-magenta-deep">+1</span>}
                  </p>
                </div>
                <div className="space-y-3 p-5">
                  <p className="text-xs text-navy/70">
                    {flight.departureAirport} {dep.time} to {flight.arrivalAirport} {arr.time}, local times · {durationBetween(flight.departureTimeUtc, flight.arrivalTimeUtc)}
                  </p>
                  <ul className="divide-y divide-dashed divide-navy/25 border-y-[1.5px] border-navy/20">
                    {flight.cabins.map((cabin) => {
                      const same = flight.id === current.flightId && cabin.cabinClass === current.cabinClass;
                      const quote = changeQuote(cabin, booking.passengers, paidTotal);
                      const blocked = same
                        ? "Your current flight and cabin"
                        : cabin.availableSeats < seats
                          ? `Only ${cabin.availableSeats} seat(s) left`
                          : clash
                            ? leg === "outbound"
                              ? "Lands after your return flight leaves"
                              : "Leaves before your outbound flight lands"
                            : undefined;
                      return (
                        <li key={cabin.id} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                          <div>
                            <p className="font-display text-base font-bold italic text-navy">{cabin.cabinClass}</p>
                            <p className="text-xs tabular-nums text-navy/70">
                              {money(cabin.totalFare, flight.currency)} for {travellers(counts)} · {cabin.availableSeats} seats left
                            </p>
                          </div>
                          <ChangeFlightOption
                            bookingId={booking.id}
                            leg={leg}
                            newFlightId={flight.id}
                            cabinClass={cabin.cabinClass}
                            flightNumber={flight.flightNumber}
                            when={`${localDay(dep.date)} at ${dep.time}`}
                            difference={quote.difference}
                            baggage={cabin.baggage}
                            tiers={flight.cancellationTiers}
                            currency={booking.price.currency}
                            airline={flight.airline.name}
                            blocked={blocked ?? quote.blocked}
                          />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </li>
            );
          })}
        </ul>
        {meta && flights.length > 0 && (
          <Pager meta={meta} label="Replacement flights" href={(page) => `${href(date)}&page=${page}`} />
        )}
      </section>
    </div>
  );
}
