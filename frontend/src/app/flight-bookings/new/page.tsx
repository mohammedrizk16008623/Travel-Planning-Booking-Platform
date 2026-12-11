import Link from "next/link";
import { Suspense } from "react";

import { Empty, ErrorNote, Loading, Steps } from "@/features/flight-bookings/components/parts";
import { placeName, RouteHeader } from "@/features/flight-bookings/components/RouteHeader";
import { StartBooking } from "@/features/flight-bookings/components/StartBooking";
import { duration, localDay, splitLocal } from "@/features/flight-bookings/format";
import type { CabinClass, FlightDetails, PassengerCounts } from "@/features/flight-bookings/types";
import { ui } from "@/features/flight-bookings/ui";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";

export const metadata = { title: "Book a flight" };

const CABINS: CabinClass[] = ["Economy", "Premium Economy", "Business", "First"];
const ID = /^[a-f0-9]{24}$/i;

/**
 * FLT-22: the start of a booking. Flight search (FLT-11) links here with
 * ?flight=<id>&cabin=Economy[&return=<id>&returnCabin=...]&adults=1&children=0&infants=0.
 */
export default function NewFlightBookingPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading label="Loading the flight" />}>
        <NewBooking searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function count(value: string | string[] | undefined, fallback: number): number {
  const n = Number(one(value));
  return Number.isInteger(n) && n >= 0 && n <= 9 ? n : fallback;
}

function whenOf(leg: FlightDetails, end: "departure" | "arrival"): string {
  const { date, time } = splitLocal(end === "departure" ? leg.departureTimeLocal : leg.arrivalTimeLocal);
  return `${localDay(date)} · ${time}`;
}

function cabin(value: string | string[] | undefined): CabinClass | null {
  const v = one(value);
  return CABINS.find((c) => c === v) ?? null;
}

async function NewBooking({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const v = one(value);
    if (v) query.set(key, v);
  }
  // ACC-10: a guest signs in and comes back to the same flight
  await requireUser(`/flight-bookings/new?${query.toString()}`, ["user"]);

  const outboundId = one(params.flight);
  const returnId = one(params.return);
  if (!outboundId || !ID.test(outboundId) || (returnId && !ID.test(returnId))) {
    return (
      <Empty title="Pick a flight first">
        <p className={ui.muted}>Start from a flight in the search results, then choose your cabin and travellers here.</p>
        <Link href="/#plan" className={ui.secondary}>Search flights</Link>
      </Empty>
    );
  }

  let legs: FlightDetails[];
  try {
    legs = await Promise.all([outboundId, ...(returnId ? [returnId] : [])].map((id) => serverApi<FlightDetails>(`/flights/${id}`)));
  } catch (error) {
    return <ErrorNote message={errorMessage(error)} back={{ href: "/flight-bookings", label: "My flights" }} />;
  }

  const closed = legs.find((leg) => leg.status !== "Scheduled" || !leg.airline.isActive);
  const counts: PassengerCounts = {
    adults: Math.max(1, count(params.adults, 1)),
    children: count(params.children, 0),
    infants: count(params.infants, 0),
  };

  return (
    <div className="space-y-8">
      <header className="space-y-5">
        <Steps current="Seats" />
        <RouteHeader
          from={{ code: legs[0].departureAirport.iata, place: placeName(legs[0].departureAirport.name), when: whenOf(legs[0], "departure") }}
          to={{ code: legs[0].arrivalAirport.iata, place: placeName(legs[0].arrivalAirport.name), when: whenOf(legs[0], "arrival") }}
          back={legs[1] ? `Back ${localDay(splitLocal(legs[1].departureTimeLocal).date)} · ${legs[1].airline.name} ${legs[1].flightNumber}` : undefined}
        />
        <p className="text-sm text-navy/70">
          {legs[0].airline.name} {legs[0].flightNumber} · {duration(legs[0].durationMinutes)} · {legs.length === 2 ? "round trip" : "one way"}
        </p>
      </header>

      {closed ? (
        <p role="alert" className={ui.error}>
          Flight {closed.flightNumber} is {closed.airline.isActive ? closed.status.toLowerCase() : "not on sale"} and can no longer be booked.
        </p>
      ) : (
        <StartBooking legs={legs} initialCabins={[cabin(params.cabin), cabin(params.returnCabin)]} initialCounts={counts} />
      )}
    </div>
  );
}
