import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";

import "@/features/flight-bookings/components/motion.css";
import "@/features/flight-bookings/components/poster2d.css";
import { CancelFlight } from "@/features/flight-bookings/airline/CancelFlight";
import { ExportPassengers } from "@/features/flight-bookings/airline/ExportPassengers";
import { AirlineTabs } from "@/features/flight-bookings/airline/workspace";
import { ErrorNote, Loading, Pager, StatusBadge } from "@/features/flight-bookings/components/parts";
import { localClock, localDay, money } from "@/features/flight-bookings/format";
import type { AirlineFlightBookings, FlightBookingStatus } from "@/features/flight-bookings/types";
import { ui } from "@/features/flight-bookings/ui";
import { errorMessage } from "@/features/platform/errors";
import { pageFromQuery } from "@/features/platform/pagination";
import { requireUser, serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";

export const metadata = { title: "Flight bookings" };

type Params = Promise<{ id: string }>;

const FILTERS: { id: string; label: string; status?: FlightBookingStatus }[] = [
  { id: "all", label: "All" },
  { id: "confirmed", label: "Confirmed", status: "Confirmed" },
  { id: "cancelled", label: "Cancelled", status: "Cancelled" },
  { id: "pending", label: "On hold", status: "Pending Payment" },
  { id: "completed", label: "Flown", status: "Completed" },
];

/** FLT-29: every booking on one of the airline's flights, seats left per cabin, CSV export. FLT-06: cancel it. */
export default function Page({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading label="Loading the flight's bookings" />}>
        <FlightBookings params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function FlightBookings({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const filter = FILTERS.find((f) => f.id === query.status) ?? FILTERS[0];
  const page = pageFromQuery(query.page);
  const here = `/account/airline/flights/${encodeURIComponent(id)}`;
  await requireUser(`${here}?status=${filter.id}&page=${page}`, ["airline_moderator"]);

  let data: AirlineFlightBookings;
  try {
    data = await serverApi<AirlineFlightBookings>(
      `/flights/${encodeURIComponent(id)}/bookings?page=${page}${filter.status ? `&status=${encodeURIComponent(filter.status)}` : ""}`,
    );
  } catch (error) {
    return <ErrorNote message={errorMessage(error)} back={{ href: "/account/airline", label: "Back to flights" }} />;
  }
  const { flight } = data;
  const scheduled = flight.status === "Scheduled";

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/account/airline" className={ui.ghost}>
          Back to flights
        </Link>
        {scheduled ? (
          <Link href={`/account/airline/${flight.airline.id}/flights/${flight.id}`} className={ui.ghost}>
            Edit route, times and cabins
          </Link>
        ) : (
          <p className="text-sm font-semibold text-navy/70">{flight.airline.name}</p>
        )}
      </div>

      <header className="dossier-sheet ribbon-pause rise-in">
        <div aria-hidden className="ribbon-tarmac border-b-[1.5px] border-navy" />
        <div className="flex flex-wrap items-end justify-between gap-4 p-5 sm:p-7">
          <div className="space-y-2">
            <h1 className="font-display text-3xl font-extrabold italic leading-none tracking-[-0.04em] text-navy sm:text-5xl">
              {flight.flightNumber}{" "}
              <span className="text-navy/60">
                {flight.origin} → {flight.destination}
              </span>
            </h1>
            <p className="text-sm font-semibold tabular-nums text-navy/80">
              {localDay(flight.departureLocal.date)} · {localClock(flight.departureLocal)}
            </p>
          </div>
          <div className="flex items-center gap-4">
            <span className={`stamp ${scheduled ? "text-navy" : "text-navy/55"}`}>{flight.status}</span>
            <Image src="/art/flights/manifest-clip.webp" alt="" width={520} height={512} className="hidden size-16 shrink-0 sm:block" />
          </div>
        </div>
      </header>

      <AirlineTabs active="" />

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Seats remaining by cabin">
        {data.seats.map((s, idx) => {
          const pct = s.capacity ? Math.round((s.taken / s.capacity) * 100) : 0;
          const hot = pct >= 85;
          return (
            <div key={s.cabinClass} className="panel flex flex-col justify-between p-4">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs font-bold text-navy/70">{s.cabinClass}</p>
                <span className={`text-xs font-bold tabular-nums ${hot ? "text-magenta-deep" : "text-navy/65"}`}>
                  {pct}% full
                </span>
              </div>
              <p className="mt-2 font-display text-3xl font-extrabold italic leading-none tracking-[-0.03em] tabular-nums text-navy">
                {s.left}{" "}
                <span className="font-body text-sm font-semibold not-italic text-navy/65">of {s.capacity} left</span>
              </p>
              <div className={`meter mt-3 ${hot ? "meter-hot" : ""}`} aria-hidden>
                <i style={{ ["--fill" as string]: `${pct}%`, ["--delay" as string]: `${0.1 + idx * 0.06}s` }} />
              </div>
              <p className="mt-1.5 text-xs tabular-nums text-navy/65">{s.taken} booked or held</p>
            </div>
          );
        })}
      </section>

      <section className="space-y-0" aria-label="Passenger manifest">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <nav aria-label="Booking status" className="gate-tabs px-1">
            {FILTERS.map((f) => (
              <Link
                key={f.id}
                href={`${here}?status=${f.id}`}
                aria-current={f.id === filter.id ? "page" : undefined}
                className="gate-tab"
              >
                {f.label}
              </Link>
            ))}
          </nav>
          <div className="pb-2">
            <ExportPassengers flightId={flight.id} flightNumber={flight.flightNumber} />
          </div>
        </div>

        {data.items.length === 0 ? (
          <section className="panel flex flex-col items-start gap-5 p-6 sm:flex-row sm:items-center sm:p-8">
            <Image src="/art/flights/manifest-clip.webp" alt="" width={520} height={512} className="size-24 shrink-0" />
            <div className="space-y-2">
              <h2 className={ui.subtitle}>No bookings here</h2>
              <p className={ui.muted}>{filter.status ? `No ${filter.label.toLowerCase()} bookings on this flight.` : "Nobody has booked this flight yet."}</p>
            </div>
          </section>
        ) : (
          <div className="manifest-sheet overflow-x-auto">
            <table className={`${ui.table} min-w-[46rem]`}>
              <thead className="bg-cream">
                <tr>
                  <th className="border-b-[1.5px] border-navy px-4 py-3 text-xs font-bold text-navy/75">Reference</th>
                  <th className="border-b-[1.5px] border-navy px-4 py-3 text-xs font-bold text-navy/75">Passengers</th>
                  <th className="border-b-[1.5px] border-navy px-4 py-3 text-xs font-bold text-navy/75">Cabin</th>
                  <th className="border-b-[1.5px] border-navy px-4 py-3 text-right text-xs font-bold text-navy/75">Seats</th>
                  <th className="border-b-[1.5px] border-navy px-4 py-3 text-xs font-bold text-navy/75">Status</th>
                  <th className="border-b-[1.5px] border-navy px-4 py-3 text-right text-xs font-bold text-navy/75">This flight</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((b) => (
                  <tr key={b.id} className="manifest-row">
                    <td className="border-b border-navy/15 px-4 py-3 align-top font-display font-extrabold italic tracking-wide text-navy">
                      {b.bookingReference ?? "On hold"}
                    </td>
                    <td className="border-b border-navy/15 px-4 py-3 align-top">
                      <ul className="space-y-0.5">
                        {b.passengers.map((p, i) => (
                          <li key={i} className="text-sm text-navy">
                            <span className="font-semibold">
                              {p.firstName} {p.lastName}
                            </span>
                            <span className="text-xs text-navy/65">
                              {p.type !== "adult" ? ` · ${p.type}` : ""}
                              {p.extraBags ? ` · +${p.extraBags} bag${p.extraBags === 1 ? "" : "s"}` : ""}
                              {p.extraBagsWeightKg ? ` (${p.extraBagsWeightKg} kg)` : ""}
                            </span>
                          </li>
                        ))}
                        {b.passengers.length === 0 && <li className="text-sm text-navy/55">Not entered yet</li>}
                      </ul>
                    </td>
                    <td className="border-b border-navy/15 px-4 py-3 align-top text-sm text-navy">{b.cabinClass ?? "None"}</td>
                    <td className="border-b border-navy/15 px-4 py-3 text-right align-top text-sm font-semibold tabular-nums text-navy">{b.seats}</td>
                    <td className="border-b border-navy/15 px-4 py-3 align-top">
                      <StatusBadge status={b.status} />
                      {b.cancelledBy && (
                        <p className="mt-1 text-xs text-navy/65">by the {b.cancelledBy === "airline" ? "airline" : "traveller"}</p>
                      )}
                    </td>
                    <td className="border-b border-navy/15 px-4 py-3 text-right align-top text-sm font-semibold tabular-nums text-navy">
                      {money(b.amountForThisFlight, b.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Pager meta={data.meta} label="Booking pages" href={(p) => `${here}?status=${filter.id}&page=${p}`} />

      {scheduled && (
        <section className="caution-desk" aria-labelledby="cancel-flight">
          <div aria-hidden className="ribbon-caution border-b-[1.5px] border-navy" />
          <div className="space-y-4 p-5 sm:p-6">
            <div className="space-y-1">
              <h2 id="cancel-flight" className={ui.subtitle}>
                Cancel this flight
              </h2>
              <p className={ui.muted}>
                Confirmed bookings are cancelled with a 100% refund, pending holds are released, and every passenger receives an in-app notice.
              </p>
            </div>
            <CancelFlight flightId={flight.id} flightNumber={flight.flightNumber} />
          </div>
        </section>
      )}
    </div>
  );
}
