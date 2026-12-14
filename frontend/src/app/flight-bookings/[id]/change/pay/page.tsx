import Link from "next/link";
import { Suspense } from "react";

import { ChangePaymentResult } from "@/features/flight-bookings/components/ChangePayment";
import { ChangePolicies } from "@/features/flight-bookings/components/ChangePolicies";
import { HoldTimer } from "@/features/flight-bookings/components/HoldTimer";
import { Empty, ErrorNote, Loading, SegmentCard } from "@/features/flight-bookings/components/parts";
import { money } from "@/features/flight-bookings/format";
import { CardPayment } from "@/features/flight-bookings/journey/CardPayment";
import { loadBooking } from "@/features/flight-bookings/server";
import { ui } from "@/features/flight-bookings/ui";

export const metadata = { title: "Pay for your flight change" };

type Params = Promise<{ id: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

/**
 * FLT-27, PAY-01: pays the fare difference of a change to a dearer flight,
 * whose seats are held for 10 minutes. The booking moves to the new flight
 * only once the backend has the payment; until then nothing changes.
 */
export default function PayChangePage({ params, searchParams }: { params: Params; searchParams: Search }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading label="Opening the payment" />}>
        <PayChange params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function PayChange({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { id } = await params;
  const query = await searchParams;
  const loaded = await loadBooking(id, "/change/pay");
  if ("error" in loaded) return <ErrorNote message={loaded.error} back={{ href: "/flight-bookings", label: "My flights" }} />;
  const { booking } = loaded;
  const href = `/flight-bookings/${booking.id}`;

  // The card was sent (?paid=1, and Stripe's own answer after a bank check)
  if (query.paid && typeof query.payment_id === "string" && /^[a-f\d]{24}$/i.test(query.payment_id)) {
    const redirect = query.redirect_status === "succeeded" || query.redirect_status === "failed" ? query.redirect_status : null;
    return <ChangePaymentResult key={query.payment_id} bookingId={booking.id} paymentId={query.payment_id} redirect={redirect} />;
  }

  const pending = booking.pendingChange;
  if (!pending) {
    return (
      <Empty page title="No change is waiting for payment">
        <p className={ui.muted}>The seats on a new flight are kept for 10 minutes. If they ran out, you still have your original flight, and a payment that arrived after that is refunded in full.</p>
        <Link href={href} className={ui.secondary}>
          View the booking
        </Link>
      </Empty>
    );
  }

  const total = money(pending.amountDue, pending.currency);
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:items-start">
      {/* A newer change is another payment: start the form afresh */}
      <CardPayment key={pending.expiresAt} bookingType="flight_change" bookingId={booking.id} total={total} expiresAt={pending.expiresAt} backTo={`${href}/change/pay?paid=1`} />

      <aside className="space-y-5" aria-label="The change">
        <div className="panel space-y-4 bg-cream p-5 sm:p-6">
          <div>
            <p className={ui.kicker}>Booking {booking.bookingReference}</p>
            <p className="font-display text-2xl font-extrabold italic tracking-[-0.03em] text-navy">
              {pending.replaces} <span className="text-magenta" aria-hidden>→</span>
              <span className="sr-only">to</span> {pending.newFlight.flightNumber}
            </p>
          </div>
          <p>
            <span className={ui.stat}>{total}</span> <span className="text-sm text-navy/70">fare difference</span>
          </p>
          <HoldTimer expiresAt={pending.expiresAt} />
          <p className={ui.muted}>You keep {pending.replaces} until this is paid.</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <Link href={`${href}/change?leg=${pending.leg}`} className={ui.ghost}>
              Choose another flight
            </Link>
            <Link href={href} className={ui.ghost}>
              Back to the booking
            </Link>
          </div>
        </div>
        <SegmentCard segment={pending.newFlight} label="New flight" />
        <div className="panel bg-cream p-5">
          <ChangePolicies baggage={pending.policies.baggage} tiers={pending.policies.cancellationTiers} currency={pending.currency} />
        </div>
      </aside>
    </div>
  );
}
