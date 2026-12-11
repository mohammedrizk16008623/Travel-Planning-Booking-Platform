import Link from "next/link";
import { Suspense } from "react";

import { CancelFlight } from "@/features/flight-bookings/airline/CancelFlight";
import { ExportPassengers } from "@/features/flight-bookings/airline/ExportPassengers";
import { AirlineTabs } from "@/features/flight-bookings/airline/workspace";
import { Empty, ErrorNote, Loading, Pager, StatusBadge } from "@/features/flight-bookings/components/parts";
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
    <div className="flex flex-col gap-6">
      <div>
        <p className={ui.kicker}>Airline moderator workspace · {flight.airline.name}</p>
        <h1 className={ui.title}>
          {flight.flightNumber} <span className="text-navy/50">{flight.origin} → {flight.destination}</span>
        </h1>
        <p className="mt-2 flex flex-wrap items-center gap-3 text-navy/75">
          <StatusBadge status={flight.status} />
          {localDay(flight.departureLocal.date)}, {localClock(flight.departureLocal)}
        </p>
      </div>
      <AirlineTabs active="" />
      <Link href="/account/airline" className={ui.ghost}>
        Back to flights
      </Link>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Seats remaining">
        {data.seats.map((s) => (
          <div key={s.cabinClass} className={ui.card}>
            <p className={ui.label}>{s.cabinClass}</p>
            <p className={ui.stat}>
              {s.left} <span className="text-base font-bold not-italic text-navy/60">of {s.capacity} left</span>
            </p>
            <div className="mt-3 h-2 border border-navy bg-cream-light" aria-hidden>
              <div className="h-full bg-navy" style={{ width: `${s.capacity ? (s.taken / s.capacity) * 100 : 0}%` }} />
            </div>
            <p className="mt-1 text-xs text-navy/60">{s.taken} booked or held</p>
          </div>
        ))}
      </section>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <nav aria-label="Booking status" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Link key={f.id} href={`${here}?status=${f.id}`} aria-current={f.id === filter.id ? "page" : undefined} className={f.id === filter.id ? ui.active : ui.secondary}>
              {f.label}
            </Link>
          ))}
        </nav>
        <ExportPassengers flightId={flight.id} flightNumber={flight.flightNumber} />
      </div>

      {data.items.length === 0 ? (
        <Empty title="No bookings here">
          <p className={ui.muted}>{filter.status ? `No ${filter.label.toLowerCase()} bookings on this flight.` : "Nobody has booked this flight yet."}</p>
        </Empty>
      ) : (
        <div className="panel overflow-x-auto p-2 sm:p-4">
          <table className={`${ui.table} min-w-[46rem]`}>
            <thead>
              <tr>
                <th className={ui.th}>Reference</th>
                <th className={ui.th}>Passengers</th>
                <th className={ui.th}>Cabin</th>
                <th className={`${ui.th} text-right`}>Seats</th>
                <th className={ui.th}>Status</th>
                <th className={`${ui.th} text-right`}>This flight</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((b) => (
                <tr key={b.id}>
                  <td className={`${ui.td} font-display font-extrabold italic`}>{b.bookingReference ?? "On hold"}</td>
                  <td className={ui.td}>
                    <ul className="space-y-0.5">
                      {b.passengers.map((p, i) => (
                        <li key={i}>
                          {p.firstName} {p.lastName}
                          <span className="text-xs text-navy/60">
                            {p.type !== "adult" ? ` · ${p.type}` : ""}
                            {p.extraBags ? ` · +${p.extraBags} bag${p.extraBags === 1 ? "" : "s"}` : ""}
                          </span>
                        </li>
                      ))}
                      {b.passengers.length === 0 && <li className="text-navy/50">Not entered yet</li>}
                    </ul>
                  </td>
                  <td className={ui.td}>{b.cabinClass ?? "None"}</td>
                  <td className={`${ui.td} text-right`}>{b.seats}</td>
                  <td className={ui.td}>
                    <StatusBadge status={b.status} />
                    {b.cancelledBy && <p className="mt-1 text-xs text-navy/60">by the {b.cancelledBy === "airline" ? "airline" : "traveller"}</p>}
                  </td>
                  <td className={`${ui.td} text-right`}>{money(b.amountForThisFlight, b.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager meta={data.meta} label="Booking pages" href={(p) => `${here}?status=${filter.id}&page=${p}`} />

      {scheduled && (
        <section className="panel space-y-3 p-5" aria-labelledby="cancel-flight">
          <h2 id="cancel-flight" className={ui.subtitle}>
            Cancel this flight
          </h2>
          <p className={ui.muted}>Confirmed bookings are cancelled with a full refund and every passenger is told why.</p>
          <CancelFlight flightId={flight.id} flightNumber={flight.flightNumber} />
        </section>
      )}
    </div>
  );
}
