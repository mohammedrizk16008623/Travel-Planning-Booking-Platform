import Link from "next/link";
import { Suspense } from "react";

import "@/features/flight-bookings/components/poster2d.css";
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
    <AirlineWorkspace tab="" path={`?when=${when}&page=${page}`} title="Flight dispatch, seat loads, passenger manifests, and cancellations.">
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
            <section className="panel grid divide-y-[1.5px] divide-navy/20 sm:grid-cols-2 sm:divide-x-[1.5px] sm:divide-y-0 lg:grid-cols-3" aria-label="Airline policies">
              <div className="flex flex-col justify-between gap-3 p-5">
                <div>
                  <h2 className="font-display text-lg font-extrabold italic tracking-[-0.02em] text-navy">Cancellation policy</h2>
                  <p className="mt-1.5 text-sm leading-6 text-navy/80">
                    {tiers.length
                      ? tiers.map((t) => `${t.refundPercentage}% from ${plural(t.daysBeforeDeparture, "day")}`).join(" · ")
                      : "Not set: passenger cancellations currently receive no refund."}
                  </p>
                </div>
                <div>
                  <Link href="/account/airline/policy" className={ui.ghost}>
                    Edit refund tiers →
                  </Link>
                </div>
              </div>
              <div className="flex flex-col justify-between gap-3 p-5">
                <div>
                  <h2 className="font-display text-lg font-extrabold italic tracking-[-0.02em] text-navy">Extra baggage rules</h2>
                  <p className="mt-1.5 text-sm leading-6 text-navy/80">
                    {airline.baggagePolicy
                      ? airline.baggagePolicy.maxExtraBagsPerPassenger > 0
                        ? `Up to ${plural(airline.baggagePolicy.maxExtraBagsPerPassenger, "bag")} per passenger at ${money(airline.baggagePolicy.extraBagPrice, "EGP")} each.`
                        : "No extra bags are sold on this airline."
                      : "No extra baggage policy has been configured yet."}
                  </p>
                </div>
                <p className="text-xs text-navy/60">Applied automatically when passengers add bags during booking.</p>
              </div>
              <div className="flex flex-col justify-between gap-3 p-5 sm:col-span-2 sm:border-t-[1.5px] sm:border-navy/20 lg:col-span-1 lg:border-t-0">
                <div>
                  <h2 className="font-display text-lg font-extrabold italic tracking-[-0.02em] text-navy">Airline profile</h2>
                  <p className="mt-1.5 text-sm leading-6 text-navy/80">Name, logo, baggage rules and scheduling new flights (FLT-01).</p>
                </div>
                <div>
                  <Link href={`/account/airline/${airline.id}`} className={ui.ghost}>
                    Manage airline →
                  </Link>
                </div>
              </div>
            </section>

            <div className="flex flex-wrap items-center justify-between gap-4 border-b-[1.5px] border-navy/20 pb-3">
              <nav aria-label="Flight schedule filter" className="inline-flex border-[1.5px] border-navy bg-cream-light">
                {(["upcoming", "past"] as const).map((w) => (
                  <Link
                    key={w}
                    href={`/account/airline?when=${w}`}
                    aria-current={when === w ? "page" : undefined}
                    className={`px-4 py-2 font-display text-sm font-extrabold italic transition-colors duration-150 ${
                      when === w ? "bg-navy text-cream-light" : "text-navy hover:bg-cream"
                    }`}
                  >
                    {w === "upcoming" ? "Upcoming flights" : "Departed flights"}
                  </Link>
                ))}
              </nav>
              {flights && (
                <p className="text-sm font-semibold tabular-nums text-navy/70">
                  {flights.meta.totalItems} {flights.meta.totalItems === 1 ? "flight" : "flights"} on dispatch
                </p>
              )}
            </div>

            {problem && <p role="alert" className={ui.error}>{problem}</p>}
            {flights && flights.items.length === 0 && (
              <Empty title={when === "upcoming" ? "No upcoming flights" : "No departed flights"}>
                <p className={ui.muted}>Flights your airline schedules appear here with live seat loads and passenger manifests.</p>
              </Empty>
            )}
            {flights && flights.items.length > 0 && (
              <ul className="space-y-4" aria-label="Flights">
                {flights.items.map((f, i) => {
                  const off = f.status !== "Scheduled";
                  return (
                    <li
                      key={f.id}
                      className={`atc-strip rise-in ${off ? "atc-strip-off" : ""}`}
                      style={{ ["--delay" as string]: `${0.05 * i}s` }}
                    >
                      <div className="atc-callsign flex flex-col justify-between gap-2">
                        <div>
                          <p className="font-display text-2xl font-extrabold italic leading-none tracking-[-0.03em] text-navy">
                            {f.flightNumber}
                          </p>
                          <p className="mt-1.5 font-display text-base font-bold italic text-navy/80">
                            {f.departureAirport} → {f.arrivalAirport}
                          </p>
                        </div>
                        <p className="text-xs font-semibold text-navy/65">{localDay(f.departureLocalDate)}</p>
                      </div>

                      <div className="flex flex-col justify-center space-y-2.5 p-4">
                        {f.cabins.length === 0 ? (
                          <p className="text-sm text-navy/60">No cabins defined</p>
                        ) : (
                          f.cabins.map((c, j) => {
                            const taken = c.totalSeats - c.seatsRemaining;
                            const fill = c.totalSeats ? Math.round((taken / c.totalSeats) * 100) : 0;
                            const hot = fill >= 85;
                            return (
                              <div key={c.cabinClass} className="grid grid-cols-[6.75rem_minmax(0,1fr)_6.5rem] items-center gap-3 text-xs text-navy">
                                <span className="truncate font-bold">{c.cabinClass}</span>
                                <span className={`meter ${hot ? "meter-hot" : ""}`}>
                                  <i style={{ ["--fill" as string]: `${fill}%`, ["--delay" as string]: `${0.16 + 0.05 * (i + j)}s` }} />
                                </span>
                                <span className="text-right tabular-nums">
                                  <strong>{c.seatsRemaining}</strong> / {c.totalSeats} left
                                </span>
                              </div>
                            );
                          })
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t-[1.5px] border-navy/15 p-4 md:flex-col md:items-end md:justify-center md:border-l-[1.5px] md:border-t-0">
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
