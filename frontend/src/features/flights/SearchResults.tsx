import Link from "next/link";
import type { FlightSearchPage } from "./types";
import type { NormalizedFlightSearch } from "./search";
import { formatDuration, publicSearchQuery } from "./search";
import { flightUi as ui } from "./ui";

export function SearchResults({ page, search, leg, title }: { page: FlightSearchPage; search: NormalizedFlightSearch; leg: "outbound" | "return"; title: string }) {
  if (!page.items.length) return <section className={`${ui.card} text-center`}><h2 className={ui.subtitle}>No {title.toLowerCase()} found</h2><p className={ui.muted}>Try another date or route.</p></section>;
  const current = leg === "outbound" ? search.page : search.returnPage;
  return <section className="space-y-5"><div><p className={ui.eyebrow}>{page.total} matching flights</p><h2 className={ui.subtitle}>{title}</h2></div>
    {page.items.map((flight) => <article key={flight.id} className="panel grid gap-5 p-5 lg:grid-cols-[1fr_auto]">
      <div><p className={ui.eyebrow}>{flight.airline.name} - {flight.flightNumber}</p><h3 className={ui.subtitle}>{flight.departureAirport} to {flight.arrivalAirport}</h3><p className={ui.muted}>{flight.departureTimeLocal.date} {flight.departureTimeLocal.time} to {flight.arrivalTimeLocal.date} {flight.arrivalTimeLocal.time} ({formatDuration((Date.parse(flight.arrivalTimeUtc) - Date.parse(flight.departureTimeUtc)) / 60000)})</p></div>
      <div className="min-w-60 space-y-2">{flight.cabins.map((cabin) => <Link key={cabin.id} href={`/flights/${flight.id}?${new URLSearchParams({ cabin: cabin.cabinClass, adults: String(search.adults), children: String(search.children), infants: String(search.infants) })}`} className="flex justify-between gap-4 border-b border-navy/20 py-2 hover:border-magenta"><span>{cabin.cabinClass}<small className="block">{cabin.availableSeats} seats</small></span><strong>{cabin.totalFare ?? cabin.price} {flight.currency}</strong></Link>)}</div>
    </article>)}
    <nav className="flex justify-between">{current > 1 ? <Link className="btn-slant-ghost" href={`/flights?${publicSearchQuery(search, leg === "outbound" ? { page: current - 1 } : { returnPage: current - 1 })}`}>Previous</Link> : <span />}{current < page.totalPages ? <Link className="btn-slant-ghost" href={`/flights?${publicSearchQuery(search, leg === "outbound" ? { page: current + 1 } : { returnPage: current + 1 })}`}>Next</Link> : null}</nav>
  </section>;
}
