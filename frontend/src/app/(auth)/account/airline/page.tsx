import Link from "next/link";
import { Suspense } from "react";

import { AirlineWorkspace } from "@/features/flight-bookings/airline/workspace";
import { CancelFlight } from "@/features/flight-bookings/airline/CancelFlight";
import { Empty, Loading, Pager, StatusBadge } from "@/features/flight-bookings/components/parts";
import { localDay, money, plural } from "@/features/flight-bookings/format";
import type { MyFlightList } from "@/features/flight-bookings/types";
import { ui } from "@/features/flight-bookings/ui";
import { errorMessage } from "@/features/platform/errors";
import { pageFromQuery } from "@/features/platform/pagination";
import { serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";

export const metadata = { title: "Airline moderator dashboard" };

/** FLT-06, FLT-29: the airline's flights, seats left per cabin, and the way into each flight's bookings. */
export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading label="Loading your airline" />}>
        <Overview searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Overview({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const when = params.when === "past" ? "past" : "upcoming";
  const page = pageFromQuery(params.page);

  return (
    <AirlineWorkspace tab="" path={`?when=${when}&page=${page}`} title="Your flights, their bookings and seats left. Cancel a flight here.">
      {async (airline) => {
        let flights: MyFlightList | null = null;
        let problem: string | null = null;
        try {
          flights = await serverApi<MyFlightList>(`/flights/mine?when=${when}&page=${page}`);
        } catch (error) {
          problem = errorMessage(error);
        }
        const tiers = airline.cancellationPolicy?.tiers ?? [];
        return (
          <>
            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Policies">
              <div className={ui.card}>
                <p className={ui.label}>Cancellation policy (FLT-09)</p>
                <p className="mt-2 text-sm text-navy">
                  {tiers.length ? tiers.map((t) => `${t.refundPercentage}% from ${plural(t.daysBeforeDeparture, "day")}`).join(" · ") : "Not set: cancellations get no refund."}
                </p>
                <Link href="/account/airline/policy" className={`${ui.ghost} mt-3`}>
                  Edit tiers →
                </Link>
              </div>
              <div className={ui.card}>
                <p className={ui.label}>Extra baggage</p>
                <p className="mt-2 text-sm text-navy">
                  {airline.baggagePolicy
                    ? airline.baggagePolicy.maxExtraBagsPerPassenger > 0
                      ? `Up to ${plural(airline.baggagePolicy.maxExtraBagsPerPassenger, "bag")} per passenger, ${money(airline.baggagePolicy.extraBagPrice, "EGP")} each`
                      : "No extra bags sold"
                    : "Not set yet"}
                </p>
              </div>
              <div className={ui.card}>
                <p className={ui.label}>Airline profile (FLT-01)</p>
                <p className="mt-2 text-sm text-navy">Name, logo, baggage policy and new flights.</p>
                <Link href={`/account/airline/${airline.id}`} className={`${ui.ghost} mt-3`}>
                  Manage airline →
                </Link>
              </div>
            </section>

            <nav aria-label="Flight dates" className="flex flex-wrap gap-2">
              {(["upcoming", "past"] as const).map((w) => (
                <Link key={w} href={`/account/airline?when=${w}`} aria-current={when === w ? "page" : undefined} className={when === w ? ui.active : ui.secondary}>
                  {w === "upcoming" ? "Upcoming" : "Departed"}
                </Link>
              ))}
            </nav>

            {problem && <p role="alert" className={ui.error}>{problem}</p>}
            {flights && flights.items.length === 0 && (
              <Empty title={when === "upcoming" ? "No upcoming flights" : "No departed flights"}>
                <p className={ui.muted}>Flights your airline schedules show here with their seats and bookings.</p>
              </Empty>
            )}
            {flights && flights.items.length > 0 && (
              <ul className="space-y-3" aria-label="Flights">
                {flights.items.map((f, i) => {
                  const off = f.status !== "Scheduled";
                  return (
                    <li
                      key={f.id}
                      className={`rise-in grid gap-4 border-[1.5px] border-navy bg-cream-light p-4 sm:grid-cols-[9rem_minmax(0,1fr)_auto] sm:items-center ${
                        off ? "border-l-[8px] border-l-navy/30 opacity-80" : "border-l-[8px] border-l-navy shadow-[0.3rem_0.3rem_0_var(--color-navy)]"
                      }`}
                      style={{ ["--delay" as string]: `${0.05 * i}s` }}
                    >
                      <div>
                        <p className="font-display text-2xl font-extrabold italic leading-none tracking-[-0.03em] text-navy">{f.flightNumber}</p>
                        <p className="mt-1 font-display text-sm font-bold italic text-navy/70">
                          {f.departureAirport} → {f.arrivalAirport}
                        </p>
                        <p className="mt-1 text-xs text-navy/60">{localDay(f.departureLocalDate)}</p>
                      </div>
                      <div className="space-y-2">
                        {f.cabins.length === 0 ? (
                          <p className="text-sm text-navy/50">No cabins</p>
                        ) : (
                          f.cabins.map((c, j) => {
                            const taken = c.totalSeats - c.seatsRemaining;
                            const fill = c.totalSeats ? Math.round((taken / c.totalSeats) * 100) : 0;
                            return (
                              <div key={c.cabinClass} className="grid grid-cols-[6.5rem_minmax(0,1fr)_6.5rem] items-center gap-3 text-xs text-navy">
                                <span className="font-bold uppercase tracking-[0.1em]">{c.cabinClass}</span>
                                <span className="meter">
                                  <i style={{ ["--fill" as string]: `${fill}%`, ["--delay" as string]: `${0.2 + 0.05 * (i + j)}s` }} />
                                </span>
                                <span className="text-right tabular-nums">
                                  <strong>{c.seatsRemaining}</strong> of {c.totalSeats} left
                                </span>
                              </div>
                            );
                          })
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 sm:flex-col sm:items-end">
                        <StatusBadge status={f.status} />
                        <Link href={`/account/airline/flights/${f.id}`} className={ui.button}>
                          Bookings
                        </Link>
                        {f.status === "Scheduled" && <CancelFlight compact flightId={f.id} flightNumber={f.flightNumber} />}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {flights && <Pager meta={flights.meta} label="Flight pages" href={(p) => `/account/airline?when=${when}&page=${p}`} />}
          </>
        );
      }}
    </AirlineWorkspace>
  );
}
