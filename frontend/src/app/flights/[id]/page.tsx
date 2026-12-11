import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { FlightDetails } from "@/features/flights/types";
import { formatDuration } from "@/features/flights/search";
import { flightUi as ui } from "@/features/flights/ui";
import { FlightStatusNotice } from "@/features/flights/FlightStatusNotice";
import { ApiError, errorMessage } from "@/features/platform/errors";
import { serverApi } from "@/features/platform/server";

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function FlightDetailsPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return <main className={ui.page}><Suspense fallback={<p role="status">Loading flight details…</p>}><Details params={params} searchParams={searchParams} /></Suspense></main>;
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
  const bookHref = (cabinClass: string) => `/flight-bookings/new?${new URLSearchParams({ flight: flight.id, cabin: cabinClass, adults: first("adults") || "1", children: first("children") || "0", infants: first("infants") || "0" })}`;
  const money = (amount: number) => new Intl.NumberFormat("en-EG", { style: "currency", currency: flight.currency }).format(amount);
  return (
    <div className="space-y-8">
      <Link href="/flights" className="btn-slant-ghost">Back to flight search</Link>
      <header className="panel grid gap-5 p-6 md:grid-cols-[1fr_auto] md:items-center">
        <div className="space-y-3"><p className={ui.eyebrow}>{flight.airline.name} · {flight.flightNumber}</p><h1 className={ui.title}>{flight.departureAirport.iata} → {flight.arrivalAirport.iata}</h1><p className="text-navy/70">{flight.departureAirport.name} to {flight.arrivalAirport.name}</p></div>
        <FlightStatusNotice status={flight.status} context="public" />
      </header>
      <section className="grid gap-5 md:grid-cols-3">
        <div className={ui.card}><p className={ui.label}>Departure - local time</p><p className="font-display text-xl font-extrabold italic text-navy">{flight.departureTimeLocal.replace("T", " ")}</p><p className={ui.muted}>{flight.departureAirport.timeZone}</p></div>
        <div className={ui.card}><p className={ui.label}>Arrival - local time</p><p className="font-display text-xl font-extrabold italic text-navy">{flight.arrivalTimeLocal.replace("T", " ")}</p><p className={ui.muted}>{flight.arrivalAirport.timeZone}</p></div>
        <div className={ui.card}><p className={ui.label}>Flight duration</p><p className="font-display text-xl font-extrabold italic text-navy">{formatDuration(flight.durationMinutes)}</p></div>
      </section>
      <section className="space-y-4"><div><p className={ui.eyebrow}>Cabin inventory</p><h2 className={ui.subtitle}>Choose how you fly</h2></div><div className="grid gap-5 lg:grid-cols-2">{flight.cabins.map((cabin) => (
        <article key={cabin.id} className={`${ui.card} ${selectedCabin === cabin.cabinClass ? "outline-2 outline-offset-2 outline-magenta" : ""}`}>
          <div className="flex justify-between gap-4"><h3 className={ui.subtitle}>{cabin.cabinClass}</h3><p className="font-display text-xl font-extrabold italic text-navy">{money(cabin.price)}</p></div>
          <p className={ui.muted}>{cabin.availableSeats} of {cabin.totalSeats} seats remaining</p>
          <p className="text-sm text-navy">Includes {cabin.freeBaggageAllowance} bag(s), up to {cabin.maxWeightPerBagKg} kg each.</p>
          {flight.status === "Scheduled" && flight.airline.isActive ? (cabin.availableSeats > 0 ? <div className="border-t border-navy/20 pt-4"><Link href={bookHref(cabin.cabinClass)} className="btn-slant"><span>Book {cabin.cabinClass}</span></Link></div> : <p className="border-t border-navy/20 pt-3 text-sm font-semibold text-navy">Sold out in this cabin.</p>) : <p className={ui.error}>This flight is not bookable.</p>}
        </article>
      ))}</div></section>
      <section className={ui.card}><h2 className={ui.subtitle}>Cancellation policy</h2>{flight.cancellationPolicy?.tiers.length ? <ul className="divide-y divide-navy/15">{flight.cancellationPolicy.tiers.map((tier) => <li key={tier.daysBeforeDeparture} className="flex justify-between gap-4 py-3 text-sm"><span>{tier.daysBeforeDeparture}+ days before departure</span><strong>{tier.refundPercentage}% refund</strong></li>)}</ul> : <p className={ui.muted}>No refundable cancellation tier is configured; the applicable refund is 0%.</p>}</section>
    </div>
  );
}
