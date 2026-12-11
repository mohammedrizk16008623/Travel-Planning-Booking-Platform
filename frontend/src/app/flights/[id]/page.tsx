import "@/features/flight-bookings/components/poster2d.css";
import "@/features/flight-bookings/components/motion.css";

import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { FlightDetails } from "@/features/flights/types";
import { formatDuration } from "@/features/flights/search";
import { flightUi as ui } from "@/features/flights/ui";
import { FlightStatusNotice } from "@/features/flights/FlightStatusNotice";
import { ApiError, errorMessage } from "@/features/platform/errors";
import { serverApi } from "@/features/platform/server";
import { PageLoading } from "@/components/site/PageLoading";

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function FlightDetailsPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return <main className={ui.page}><Suspense fallback={<PageLoading label="Loading flight details…" />}><Details params={params} searchParams={searchParams} /></Suspense></main>;
}

async function Details({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { id } = await params;
  const query = await searchParams;
  let flight: FlightDetails;
  try {
    flight = await serverApi<FlightDetails>(`/flights/${encodeURIComponent(id)}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    return <p role="alert" className={ui.error}>{errorMessage(error)}</p>;
  }
  const selectedCabin = Array.isArray(query.cabin) ? query.cabin[0] : query.cabin;
  // FLT-22: the travellers chosen in the search carry over to the booking journey
  const first = (key: string) => { const value = query[key]; return (Array.isArray(value) ? value[0] : value) ?? ""; };
  const travellers = { adults: first("adults") || "1", children: first("children") || "0", infants: first("infants") || "0" };
  // FLT-12: opened from a round-trip search, this page books that leg of the trip, not a one-way flight
  const search = new URLSearchParams(first("search"));
  const roundTrip = Boolean(search.get("return"));
  const leg = first("leg");
  const backHref = roundTrip ? `/flights?${search}` : "/flights";
  const bookHref = (cabinClass: string) => {
    if (!roundTrip) return `/flight-bookings/new?${new URLSearchParams({ flight: flight.id, cabin: cabinClass, ...travellers })}`;
    const outbound = search.get("outboundFlight");
    const outboundCabin = search.get("outboundCabin");
    if (leg === "return" && outbound && outboundCabin) return `/flight-bookings/new?${new URLSearchParams({ flight: outbound, cabin: outboundCabin, return: flight.id, returnCabin: cabinClass, ...travellers })}`;
    if (leg === "return") return `${backHref}#return-flights`;
    const picked = new URLSearchParams(search);
    picked.set("outboundFlight", flight.id);
    picked.set("returnPage", "1");
    picked.set("outboundCabin", cabinClass);
    return `/flights?${picked}#return-flights`;
  };
  const bookLabel = (cabinClass: string) => !roundTrip ? `Book ${cabinClass}` : leg === "return" ? (search.get("outbound") ? `Book the trip with ${cabinClass}` : "Pick an outbound first") : `Fly out in ${cabinClass}`;
  const money = (amount: number) => new Intl.NumberFormat("en-EG", { style: "currency", currency: flight.currency }).format(amount);
  const when = (value: string) => { const [date, time = ""] = value.split("T"); return { date, time: time.slice(0, 5) }; };
  const out = when(flight.departureTimeLocal);
  const arrive = when(flight.arrivalTimeLocal);
  const bookable = flight.status === "Scheduled" && flight.airline.isActive;
  return (
    <div className="space-y-10">
      <Link href={backHref} className="btn-slant-ghost text-sm">Back to flight search</Link>
      <header className="dossier-sheet ribbon-pause rise-in">
        <div aria-hidden className="ribbon-baggage border-b-[1.5px] border-navy" />
        <div className="space-y-6 p-5 sm:p-7">
          <p className={ui.eyebrow}>{flight.airline.name} · {flight.flightNumber}</p>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
            <div className="min-w-0">
              <h1 className="font-display text-4xl font-extrabold italic leading-none tracking-[-0.04em] text-navy sm:text-6xl">{flight.departureAirport.iata}</h1>
              <p className="mt-2 text-sm leading-5 text-navy/70">{flight.departureAirport.name}</p>
            </div>
            <div className="flex flex-col items-center gap-1.5 text-center">
              <Image src="/sprites/planes/plane-side.webp" alt="" width={77} height={24} className="h-auto w-14 sm:w-24" />
              <span className="border-t border-dashed border-navy/40 pt-1 text-xs font-semibold tabular-nums text-navy/70">{formatDuration(flight.durationMinutes)}</span>
            </div>
            <div className="min-w-0 text-right">
              <p className="font-display text-4xl font-extrabold italic leading-none tracking-[-0.04em] text-navy sm:text-6xl"><span className="sr-only">to </span>{flight.arrivalAirport.iata}</p>
              <p className="mt-2 text-sm leading-5 text-navy/70">{flight.arrivalAirport.name}</p>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-5 border-t-[1.5px] border-dashed border-navy/30 pt-5 sm:grid-cols-3">
            <div><dt className={ui.label}>Departs, local time</dt><dd className="mt-1 font-display text-xl font-extrabold italic tabular-nums text-navy">{out.time}</dd><dd className="text-xs text-navy/60">{out.date} · {flight.departureAirport.timeZone}</dd></div>
            <div className="text-right sm:text-left"><dt className={ui.label}>Lands, local time</dt><dd className="mt-1 font-display text-xl font-extrabold italic tabular-nums text-navy">{arrive.time}</dd><dd className="text-xs text-navy/60">{arrive.date} · {flight.arrivalAirport.timeZone}</dd></div>
            <div className="col-span-2 self-center sm:col-span-1"><FlightStatusNotice status={flight.status} context="public" /></div>
          </dl>
        </div>
      </header>

      <section className="space-y-5">
        <div><p className={ui.eyebrow}>Cabins on this flight</p><h2 className={ui.subtitle}>Choose how you fly</h2></div>
        <ul className="grid gap-6 lg:grid-cols-2">{flight.cabins.map((cabin) => {
          const chosen = selectedCabin === cabin.cabinClass;
          return <li key={cabin.id} className={`coupon ${chosen ? "shadow-[0.45rem_0.45rem_0_var(--color-magenta)]" : ""}`}>
            <div className="coupon-stub flex flex-col justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-navy/60">{chosen ? "Your pick" : "Cabin"}</p>
                <h3 className="mt-1 font-display text-xl font-extrabold italic leading-tight tracking-[-0.03em] text-navy">{cabin.cabinClass}</h3>
              </div>
              <p className="border-t border-navy/20 pt-2 font-display text-lg font-extrabold tabular-nums text-navy">{money(cabin.price)}<span className="block text-xs font-semibold text-navy/60">per adult</span></p>
            </div>
            <div className="flex flex-col justify-between gap-4 p-5">
              <ul className="space-y-1.5 text-sm text-navy">
                <li><strong className="tabular-nums">{cabin.availableSeats}</strong> of {cabin.totalSeats} seats left</li>
                <li>{cabin.freeBaggageAllowance} checked {cabin.freeBaggageAllowance === 1 ? "bag" : "bags"} included, up to {cabin.maxWeightPerBagKg} kg each</li>
              </ul>
              {bookable ? (cabin.availableSeats > 0
                ? <Link href={bookHref(cabin.cabinClass)} className="btn-slant self-start text-sm"><span>{bookLabel(cabin.cabinClass)}</span></Link>
                : <p className="text-sm font-semibold text-navy/70">Sold out in this cabin.</p>)
                : <p className="text-sm font-semibold text-magenta-deep">This flight is not bookable.</p>}
            </div>
          </li>;
        })}</ul>
      </section>

      <section className="grid gap-6 md:grid-cols-[minmax(0,1fr)_14rem] md:items-start">
        <div className="space-y-3">
          <p className={ui.eyebrow}>If plans change</p>
          <h2 className={ui.subtitle}>Cancellation policy</h2>
          {flight.cancellationPolicy?.tiers.length
            ? <ul className="border-y-[1.5px] border-navy">{[...flight.cancellationPolicy.tiers].sort((a, b) => b.daysBeforeDeparture - a.daysBeforeDeparture).map((tier) => <li key={tier.daysBeforeDeparture} className="flex justify-between gap-4 border-b border-dashed border-navy/25 py-3 text-sm last:border-b-0"><span>{tier.daysBeforeDeparture} or more days before departure</span><strong className="font-display italic tabular-nums">{tier.refundPercentage}% back</strong></li>)}</ul>
            : <p className={ui.muted}>This airline has no refund tiers, so a cancellation refunds 0%.</p>}
        </div>
        <Image src="/art/flights/passport.webp" alt="" width={220} height={220} className="mx-auto hidden h-auto w-44 rotate-3 md:block" />
      </section>
    </div>
  );
}
