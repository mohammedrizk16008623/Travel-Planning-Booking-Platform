import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Empty, ErrorNote, Loading } from "@/features/flight-bookings/components/parts";
import { Journey } from "@/features/flight-bookings/journey/Journey";
import { holdOpen, loadBooking } from "@/features/flight-bookings/server";
import type { CabinClass, FlightBookingDetail, FlightDetails, PassengerCounts } from "@/features/flight-bookings/types";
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
 * The whole booking then happens here as one 3D journey (journey/Journey.tsx):
 * cabin, seats (FLT-28), passengers (FLT-19, FLT-21), payment (PAY-01) and the
 * boarding pass (FLT-23). Once seats are held the URL is ?booking=<id>, so a
 * reload carries on; Stripe's bank check comes back with &payment_id=<id>.
 */
export default function NewFlightBookingPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main data-no-section-menu>
      <Suspense fallback={<div className={ui.page}><Loading label="Loading the flight" /></div>}>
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

  // A booking already under way: its own flights and cabins
  const bookingId = one(params.booking);
  let booking: FlightBookingDetail | null = null;
  if (bookingId && ID.test(bookingId)) {
    const loaded = await loadBooking(bookingId, "");
    if ("error" in loaded) return <div className={ui.page}><ErrorNote message={loaded.error} back={{ href: "/flight-bookings", label: "My flights" }} /></div>;
    booking = loaded.booking;
    if (booking.status === "Confirmed") redirect(`/flight-bookings/${booking.id}/confirmation`);
    if (!holdOpen(booking)) {
      return (
        <div className={ui.page}>
          <Empty page title="This hold has run out">
            <p className={ui.muted}>Seats are kept for 10 minutes. The booking was not made, and a payment that went through after the hold ran out is refunded in full automatically. Start again from the flight to hold new seats.</p>
            <Link href={`/flight-bookings/${booking.id}`} className={ui.secondary}>View the booking</Link>
          </Empty>
        </div>
      );
    }
  }

  const outboundId = booking ? booking.segments[0].flightId : one(params.flight);
  const returnId = booking ? booking.segments[1]?.flightId : one(params.return);
  if (!outboundId || !ID.test(outboundId) || (returnId && !ID.test(returnId))) {
    return (
      <div className={ui.page}>
        <Empty page title="Pick a flight first">
          <p className={ui.muted}>Start from a flight in the search results, then choose your cabin and travellers here.</p>
          <Link href="/#plan" className={ui.secondary}>Search flights</Link>
        </Empty>
      </div>
    );
  }

  let legs: FlightDetails[];
  try {
    legs = await Promise.all([outboundId, ...(returnId ? [returnId] : [])].map((id) => serverApi<FlightDetails>(`/flights/${id}`)));
  } catch (error) {
    return <div className={ui.page}><ErrorNote message={errorMessage(error)} back={{ href: "/flight-bookings", label: "My flights" }} /></div>;
  }

  const closed = legs.find((leg) => leg.status !== "Scheduled" || !leg.airline.isActive);
  const counts: PassengerCounts = {
    adults: Math.max(1, count(params.adults, 1)),
    children: count(params.children, 0),
    infants: count(params.infants, 0),
  };

  const paymentId = one(params.payment_id);
  if (closed && !booking) {
    return (
      <div className={ui.page}>
        <p role="alert" className={ui.error}>
          Flight {closed.flightNumber} is {closed.airline.isActive ? closed.status.toLowerCase() : "not on sale"} and can no longer be booked.
        </p>
      </div>
    );
  }
  return (
    <Journey
      legs={legs}
      initialCabins={[cabin(params.cabin), cabin(params.returnCabin)]}
      initialCounts={counts}
      booking={booking}
      paymentId={booking && paymentId && ID.test(paymentId) ? paymentId : null}
    />
  );
}
