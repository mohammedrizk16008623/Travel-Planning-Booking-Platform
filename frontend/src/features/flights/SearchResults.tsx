import Image from "next/image";
import Link from "next/link";
import type { CabinClass, FlightSearchItem, FlightSearchPage } from "./types";
import type { NormalizedFlightSearch } from "./search";
import { formatDuration, publicSearchQuery } from "./search";
import { flightUi as ui } from "./ui";

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** "2026-12-31T09:15" (the airport's own clock, GEN-06) as its day and time */
function local(value: string) {
  const [date, time = ""] = value.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d);
  return { day: DAY.format(new Date(utc)), time: time.slice(0, 5), dayNumber: Math.round(utc / 86_400_000) };
}

/** GEN-06: the arrival's local day against the departure's: "+1", "+2", "−1" */
function dayShift(from: { dayNumber: number }, to: { dayNumber: number }): string | null {
  const days = to.dayNumber - from.dayNumber;
  return days === 0 ? null : days > 0 ? `+${days}` : `−${-days}`;
}

function price(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-EG", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${Math.round(amount)} ${currency}`;
  }
}

/**
 * FLT-11, FLT-12, FLT-15: one page of flights, each as a flight coupon. On a
 * round trip, a fare on an outbound flight is picked here (kept in the URL),
 * and a fare on a return flight then books both legs as one booking.
 */
export function SearchResults({ page, search, leg, title, outboundLands }: { page: FlightSearchPage; search: NormalizedFlightSearch; leg: "outbound" | "return"; title: string; outboundLands?: string }) {
  if (!page.items.length) return <section className="dossier-sheet flex flex-col items-center gap-3 p-8 text-center">
    <Image src="/art/flights/luggage-tag.webp" alt="" width={120} height={120} className="h-20 w-auto -rotate-6" />
    <h2 className={ui.subtitle}>No {title.toLowerCase()} on this date</h2>
    <p className={ui.muted}>Try another day, a different cabin, or a wider price range.</p>
  </section>;
  const current = leg === "outbound" ? search.page : search.returnPage;
  const pageHref = (to: number) => `/flights?${publicSearchQuery(search, leg === "outbound" ? { page: to } : { returnPage: to })}`;
  const roundTrip = Boolean(search.returnDate);
  return <section id={leg === "return" ? "return-flights" : undefined} className="scroll-mt-24 space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <h2 className={ui.subtitle}>{title}</h2>
      <p className="text-sm font-semibold text-navy/65">{page.total} {page.total === 1 ? "flight" : "flights"}{page.totalPages > 1 && ` · page ${current} of ${page.totalPages}`}</p>
    </div>
    {roundTrip && <p className="text-sm font-semibold text-navy/75">{leg === "outbound"
      ? (search.outbound ? "Outbound fare chosen. Pick a return fare below to book both flights together." : "Step 1 of 2: pick a fare for your outbound flight.")
      : (search.outbound ? "Step 2 of 2: pick a return fare to book both flights as one trip." : "Pick an outbound fare above first, then your return fare here.")}</p>}
    <ul className="space-y-5">{page.items.map((flight) => <li key={flight.id}><Result flight={flight} search={search} leg={leg} tooEarly={Boolean(outboundLands && Date.parse(flight.departureTimeUtc) <= Date.parse(outboundLands))} /></li>)}</ul>
    {page.totalPages > 1 && <nav aria-label={`${title} pages`} className="flex justify-between">
      {current > 1 ? <Link className="btn-slant-ghost text-sm" href={pageHref(current - 1)}>Earlier flights</Link> : <span />}
      {current < page.totalPages && <Link className="btn-slant-ghost text-sm" href={pageHref(current + 1)}>More flights</Link>}
    </nav>}
  </section>;
}

function Result({ flight, search, leg, tooEarly = false }: { flight: FlightSearchItem; search: NormalizedFlightSearch; leg: "outbound" | "return"; tooEarly?: boolean }) {
  const out = local(flight.departureTimeLocal);
  const back = local(flight.arrivalTimeLocal);
  const shift = dayShift(out, back);
  const minutes = (Date.parse(flight.arrivalTimeUtc) - Date.parse(flight.departureTimeUtc)) / 60000;
  const travellers = { adults: String(search.adults), children: String(search.children), infants: String(search.infants) };
  const roundTrip = Boolean(search.returnDate);
  // FLT-12: on a round trip the details page keeps the search and the leg, to come back to the same pick
  const details = (cabinClass: string) => `/flights/${flight.id}?${new URLSearchParams({ cabin: cabinClass, ...travellers, ...(roundTrip ? { leg, search: publicSearchQuery(search) } : {}) })}`;
  // One way: the flight's page. Round trip: pick the outbound here, then book
  // both legs from the return fare (the booking page takes flight + return)
  const fareHref = (cabinClass: CabinClass) => {
    if (!roundTrip) return details(cabinClass);
    if (leg === "outbound") return `/flights?${publicSearchQuery({ ...search, outbound: flight.id, outboundCabin: cabinClass })}#return-flights`;
    if (!search.outbound || !search.outboundCabin) return details(cabinClass);
    return `/flight-bookings/new?${new URLSearchParams({ flight: search.outbound, cabin: search.outboundCabin, return: flight.id, returnCabin: cabinClass, ...travellers })}`;
  };
  const chosen = (cabinClass: CabinClass) => roundTrip && leg === "outbound" && search.outbound === flight.id && search.outboundCabin === cabinClass;
  return <article className="coupon">
    <div className="coupon-stub flex flex-col justify-between gap-2">
      <div>
        <p className="text-xs font-bold text-navy/60">{flight.airline.name}</p>
        <p className="mt-1 font-display text-xl font-extrabold italic leading-tight tracking-[-0.03em] text-navy">{flight.flightNumber}</p>
      </div>
      <p className="border-t border-navy/20 pt-2 text-sm font-semibold text-navy/80">{out.day}</p>
      {roundTrip && <Link href={details(flight.cabins[0]?.cabinClass ?? "Economy")} className="text-xs font-semibold text-navy/65 underline underline-offset-4 hover:text-magenta-deep">Flight details</Link>}
    </div>
    <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-center">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <div>
          <p className="font-display text-3xl font-extrabold italic leading-none tracking-[-0.03em] text-navy">{flight.departureAirport}</p>
          <p className="mt-1.5 font-display text-lg font-bold tabular-nums text-navy">{out.time}</p>
        </div>
        <div className="flex flex-col items-center gap-1.5 text-center">
          <Image src="/sprites/planes/plane-side.webp" alt="" width={77} height={24} className="h-auto w-12 sm:w-16" />
          <span className="border-t border-dashed border-navy/40 pt-1 text-xs font-semibold tabular-nums text-navy/70">{formatDuration(minutes)}</span>
        </div>
        <div className="text-right">
          <p className="font-display text-3xl font-extrabold italic leading-none tracking-[-0.03em] text-navy">{flight.arrivalAirport}</p>
          <p className="mt-1.5 font-display text-lg font-bold tabular-nums text-navy">{back.time}{shift && <sup className="ml-0.5 text-xs text-magenta-deep" title={`Arrives ${back.day}, local time`}>{shift}</sup>}</p>
        </div>
      </div>
      {tooEarly ? <p className="border-t-[1.5px] border-dashed border-navy/30 pt-3 text-sm font-semibold text-navy/70 lg:border-l-[1.5px] lg:border-t-0 lg:pl-5 lg:pt-0">Leaves before your outbound flight lands. Pick a later return.</p> : <ul className="border-t-[1.5px] border-dashed border-navy/30 pt-3 lg:border-l-[1.5px] lg:border-t-0 lg:pl-5 lg:pt-0">
        {flight.cabins.map((cabin) => <li key={cabin.id}>
          <Link
            href={fareHref(cabin.cabinClass)}
            scroll={!(roundTrip && leg === "outbound")}
            aria-current={chosen(cabin.cabinClass) ? "true" : undefined}
            className={`group flex items-center justify-between gap-3 border-b border-navy/15 py-2.5 last:border-b-0 focus-visible:outline-2 focus-visible:outline-magenta ${chosen(cabin.cabinClass) ? "-mx-2 bg-navy px-2 text-cream [&_*]:!text-cream" : ""}`}
          >
            <span>
              <span className="block font-display text-sm font-extrabold italic text-navy group-hover:text-magenta-deep">{cabin.cabinClass}{chosen(cabin.cabinClass) && " · chosen"}</span>
              <span className="text-xs text-navy/60">{cabin.availableSeats} {cabin.availableSeats === 1 ? "seat" : "seats"} left</span>
            </span>
            <span className="flex items-center gap-2 font-display text-base font-extrabold tabular-nums text-navy">
              {price(cabin.totalFare ?? cabin.price, flight.currency)}
              <span aria-hidden className="text-navy/40 transition-transform group-hover:translate-x-0.5 group-hover:text-magenta">→</span>
            </span>
          </Link>
        </li>)}
      </ul>}
    </div>
  </article>;
}
