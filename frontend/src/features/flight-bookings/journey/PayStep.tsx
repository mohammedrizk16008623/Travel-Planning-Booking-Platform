"use client";

// PAY-01: the payment page the check-out kiosk hands over to once the card is
// on its reader (JourneyKiosk.tsx). Stripe's form takes the card
// (CardPayment.tsx). Sent, or back from the bank's own check (3-D Secure), the
// traveller goes back to the kiosk with the payment's id, where the kiosk
// waits for the backend's confirmation and prints the pass.
import Link from "next/link";

import { HoldTimer } from "../components/HoldTimer";
import { money, plural } from "../format";
import type { FlightBookingDetail } from "../types";
import { ui } from "../ui";
import { CardPayment } from "./CardPayment";
import { kioskUrl } from "./paymentReturn";

export function PayStep({ booking }: { booking: FlightBookingDetail }) {
  const total = money(booking.price.totalPrice, booking.price.currency);
  const first = booking.segments[0];
  const back = booking.segments[1];
  const kiosk = kioskUrl(booking.id);

  return (
    <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] md:items-start">
      <CardPayment bookingType="flight" bookingId={booking.id} total={total} expiresAt={booking.holdExpiresAt ?? null} backTo={kiosk} checkoutHref={`/checkout/flight/${booking.id}/payment`} />

      <aside className="panel bg-cream p-5 sm:p-6" aria-label="Trip">
        <p className={ui.kicker}>The trip</p>
        <p className="font-display text-3xl font-extrabold italic tracking-[-0.03em] text-navy">
          {first.origin.iata} <span className="text-magenta" aria-hidden>→</span>
          <span className="sr-only">to</span> {first.destination.iata}
          {back && <span className="text-navy/60"> and back</span>}
        </p>
        <p className="mt-1 text-sm text-navy/70">
          {first.flightNumber}
          {back ? `, ${back.flightNumber}` : ""} · {first.cabinClass} · {plural(booking.passengers.length, "passenger")}
        </p>
        <p className={`${ui.stat} mt-5`}>{total}</p>
        {booking.holdExpiresAt && (
          <div className="mt-4">
            <HoldTimer expiresAt={booking.holdExpiresAt} />
          </div>
        )}
        <Link href={kiosk} className={`${ui.ghost} mt-6 inline-flex`}>
          Back to the kiosk
        </Link>
      </aside>
    </div>
  );
}
