import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";

import "@/features/flight-bookings/components/poster2d.css";
import { Legs, Passengers, Receipt } from "@/features/flight-bookings/components/BookingSummary";
import { CancelBooking } from "@/features/flight-bookings/components/CancelBooking";
import { HoldTimer } from "@/features/flight-bookings/components/HoldTimer";
import { ErrorNote, Loading, TierTable } from "@/features/flight-bookings/components/parts";
import { RouteHeader, routeOf } from "@/features/flight-bookings/components/RouteHeader";
import { TicketDownload } from "@/features/flight-bookings/components/TicketActions";
import { localDay, money, postcardFor, travellers } from "@/features/flight-bookings/format";
import { changeableLegs, hasDeparted, holdOpen, loadBooking } from "@/features/flight-bookings/server";
import type { FlightBookingDetail, FlightChangeRecord } from "@/features/flight-bookings/types";
import { ui } from "@/features/flight-bookings/ui";
import { SeatSelector } from "@/features/flights/SeatSelector";
import { RefundStatus } from "@/features/refunds/RefundStatus";

type Params = Promise<{ id: string }>;

export const metadata = { title: "Flight booking" };

/** FLT-25: one booking in full. FLT-26: cancel it. FLT-27: change a flight. PAY-03: its refund. */
export default function FlightBookingDetailsPage({ params }: { params: Params }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading label="Loading the booking" />}>
        <FlightBookingDetails params={params} />
      </Suspense>
    </main>
  );
}

/** The status stamp's ink: magenta only for the one that needs doing */
const STAMP: Record<string, string> = {
  "Pending Payment": "text-magenta-deep",
  Confirmed: "text-navy",
  Completed: "text-navy/70",
  Cancelled: "text-navy/55",
  Expired: "text-navy/55",
};

const BACK: Record<string, string> = {
  "Pending Payment": "pending",
  Confirmed: "upcoming",
  Completed: "past",
  Cancelled: "cancelled",
};

async function FlightBookingDetails({ params }: { params: Params }) {
  const { id } = await params;
  const result = await loadBooking(id, "");
  if ("error" in result) return <ErrorNote message={result.error} back={{ href: "/flight-bookings", label: "Back to my flights" }} />;
  const { booking } = result;
  const first = booking.segments[0];
  const last = booking.segments[booking.segments.length - 1];
  const open = holdOpen(booking);
  const departed = hasDeparted(booking);
  const paid = booking.status === "Confirmed" || booking.status === "Completed";
  const destCard = postcardFor(first.destination.iata);

  return (
    <div className="space-y-8">
      <Link href={`/flight-bookings?group=${BACK[booking.status] ?? "upcoming"}`} className={ui.ghost}>
        Back to my flights
      </Link>

      <header className="dossier-sheet ribbon-pause rise-in">
        <div aria-hidden className="ribbon-baggage border-b-[1.5px] border-navy" />
        <div className="space-y-6 p-5 sm:p-7">
          <RouteHeader {...routeOf(booking.segments)} />
          <div className="grid gap-5 border-t-[1.5px] border-dashed border-navy/40 pt-5 lg:grid-cols-[1fr_auto] lg:items-center">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <span className={`stamp ${STAMP[booking.status] ?? "text-navy"}`}>{booking.status}</span>
              <div>
                <h1 className="font-display text-2xl font-extrabold italic tracking-[-0.03em] text-navy sm:text-3xl">
                  {booking.bookingReference ? (
                    <>
                      Booking <span className="tracking-[0.06em]">{booking.bookingReference}</span>
                    </>
                  ) : (
                    `${first.origin.city ?? first.origin.iata} to ${first.destination.city ?? first.destination.iata}`
                  )}
                </h1>
                <p className="mt-1 text-sm text-navy/75">
                  {booking.tripType === "round-trip" ? "Round trip" : "One way"} · {travellers(booking.passengerCounts)} · {localDay(first.departureLocal.date)}
                  {booking.segments.length === 2 && ` to ${localDay(last.departureLocal.date)}`}
                </p>
              </div>
              {destCard && (
                <Image
                  src={destCard}
                  alt=""
                  width={180}
                  height={117}
                  className="ml-auto hidden h-14 w-auto rotate-2 border-[1.5px] border-navy object-cover shadow-[0.2rem_0.2rem_0_var(--color-navy)] sm:block lg:ml-2"
                />
              )}
            </div>
            {paid && booking.bookingReference && (
              <div className="flex flex-wrap items-center gap-3">
                <Link href={`/flight-bookings/${booking.id}/confirmation`} className={ui.secondary}>
                  Boarding passes
                </Link>
                <TicketDownload bookingId={booking.id} reference={booking.bookingReference} primary={false} />
              </div>
            )}
          </div>
        </div>
      </header>

      {booking.status === "Pending Payment" && <PendingPanel booking={booking} open={open} />}
      {booking.status === "Expired" && (
        <p className={ui.note}>The 10-minute hold ran out before payment, so the seats went back on sale. A payment that arrived after that is refunded in full.</p>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="min-w-0 space-y-6">
          <Legs booking={booking} />
          <Passengers booking={booking} />
          {/* FLT-28 (optional): choose or change seats (flights feature) */}
          {(booking.status === "Confirmed" || holdOpen(booking)) && !hasDeparted(booking) && (
            <SeatSelector bookingId={booking.id} legs={booking.tripType === "round-trip" ? ["outbound", "return"] : ["outbound"]} />
          )}
        </div>
        <div className="min-w-0 space-y-6">
          <Receipt booking={booking} />
          {paid && (
            <section className="panel space-y-3 p-5" aria-labelledby="refund-rules">
              <h2 id="refund-rules" className={ui.subtitle}>
                Refund rules
              </h2>
              <p className="text-xs text-navy/70">Counted from the first departure, as accepted when booking.</p>
              <TierTable tiers={booking.policies[0]?.cancellationTiers ?? []} />
            </section>
          )}
          {booking.status === "Confirmed" && <ChangeDesk booking={booking} />}
          {booking.status === "Confirmed" && !departed && <CancelBooking bookingId={booking.id} />}
          {booking.status === "Confirmed" && departed && <p className={ui.note}>The flight has departed, so the booking can no longer be cancelled.</p>}
        </div>
      </div>

      <Changes changes={booking.changes ?? []} currency={booking.price.currency} />
      <Cancellation booking={booking} />
    </div>
  );
}

/** FLT-27 (optional): the way to another flight, or the change waiting for payment. */
function ChangeDesk({ booking }: { booking: FlightBookingDetail }) {
  const pending = booking.pendingChange;
  const legs = changeableLegs(booking).map((leg) => ({ leg, segment: booking.segments[leg === "return" ? 1 : 0] }));
  if (!pending && legs.length === 0) return null;
  return (
    <section className="panel space-y-3 p-5" aria-labelledby="change-title">
      <h2 id="change-title" className={ui.subtitle}>
        Change a flight
      </h2>
      {pending ? (
        <div role="status" className="space-y-4">
          <p className={ui.note}>
            The move from {pending.replaces} to {pending.newFlight.flightNumber} is waiting for {money(pending.amountDue, pending.currency)}. You keep {pending.replaces} until it is paid.
          </p>
          <HoldTimer expiresAt={pending.expiresAt} />
          <Link href={`/flight-bookings/${booking.id}/change/pay`} className="btn-slant">
            <span>Pay the difference</span>
          </Link>
        </div>
      ) : (
        <>
          <p className={ui.muted}>Same airline and airports, another day or cabin. No change fee: a cheaper flight is refunded, and for a dearer one you pay the difference.</p>
          <div className="flex flex-wrap gap-3">
            {legs.map(({ segment, leg }) => (
              <Link key={leg} href={`/flight-bookings/${booking.id}/change?leg=${leg}`} className={ui.secondary}>
                {booking.segments.length === 2 ? `Change ${leg === "return" ? "return" : "outbound"} ${segment.flightNumber}` : `Change ${segment.flightNumber}`}
              </Link>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** FLT-27: changes already made, newest first, with any refund (PAY-03). */
function Changes({ changes, currency }: { changes: FlightChangeRecord[]; currency: string }) {
  if (changes.length === 0) return null;
  return (
    <section id="changes" className="space-y-3 scroll-mt-24" aria-labelledby="changes-title">
      <h2 id="changes-title" className={ui.subtitle}>
        Flight changes
      </h2>
      <ol className="space-y-3">
        {[...changes].reverse().map((change) => (
          <li key={change.changedAt} className="panel grid gap-2 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div>
              <p className="font-display text-base font-bold italic text-navy">
                {change.from.flightNumber} {change.from.cabinClass} → {change.to.flightNumber} {change.to.cabinClass}
              </p>
              <p className="text-xs text-navy/70">
                {change.leg === "return" ? "Return" : "Outbound"} flight, changed{" "}
                {new Date(change.changedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
              </p>
            </div>
            <p className="text-sm font-semibold tabular-nums text-navy sm:text-right">
              {change.refundAmount > 0
                ? `${money(change.refundAmount, currency)} refund · ${change.refundStatus}`
                : change.priceDifference > 0
                  ? `${money(change.priceDifference, currency)} paid`
                  : "Same price"}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function PendingPanel({ booking, open }: { booking: FlightBookingDetail; open: boolean }) {
  if (!open) return <p className={ui.note}>The 10-minute hold has run out and the seats went back on sale.</p>;
  const next = booking.detailsSubmittedAt
    ? { href: `/flight-bookings/${booking.id}/review`, label: "Review and pay" }
    : { href: `/flight-bookings/${booking.id}/passengers`, label: "Add the passengers" };
  return (
    <section className="caution-desk" aria-label="Finish booking">
      <div aria-hidden className="ribbon-caution border-b-[1.5px] border-navy" />
      <div className="space-y-4 p-5">
        <HoldTimer expiresAt={booking.holdExpiresAt!} />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className={ui.muted}>{booking.detailsSubmittedAt ? "Passengers are in. Pay before the hold runs out." : "Add who is flying to keep these seats."}</p>
          <Link href={next.href} className={ui.primary}>
            <span>{next.label}</span>
          </Link>
        </div>
      </div>
    </section>
  );
}

function Cancellation({ booking }: { booking: FlightBookingDetail }) {
  const cancellation = booking.cancellation;
  if (!cancellation) return null;
  return (
    <section className="space-y-4" aria-labelledby="cancellation-title">
      <div className="caution-desk">
        <div aria-hidden className="ribbon-caution border-b-[1.5px] border-navy" />
        <div className="space-y-2 p-5">
          <h2 id="cancellation-title" className={ui.subtitle}>
            {cancellation.cancelledBy === "airline" ? "The airline cancelled this flight" : "You cancelled this booking"}
          </h2>
          {cancellation.cancelledAt && (
            <p className="text-sm text-navy">
              On{" "}
              {new Date(cancellation.cancelledAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
            </p>
          )}
          {cancellation.reason && <p className="text-sm text-navy">Reason: {cancellation.reason}</p>}
          <p className="text-sm font-semibold tabular-nums text-navy">Refund: {cancellation.refundPercentage}% of the amount paid</p>
        </div>
      </div>

      {/* PAY-03: refund status (payments feature) */}
      {(cancellation.refundAmount > 0 || cancellation.refundId !== null) && (
        <RefundStatus
          bookingType="flight"
          bookingId={booking.id}
          currency={booking.price.currency}
          summary={{
            amount: cancellation.refundAmount,
            percentage: cancellation.refundPercentage,
            status: cancellation.refundStatus,
            refundId: cancellation.refundId,
          }}
        />
      )}
      {cancellation.refundAmount === 0 && !cancellation.refundId && (
        <p role="status" className={ui.note}>
          No refund applies to this cancellation under the airline&apos;s cancellation policy.
        </p>
      )}
    </section>
  );
}
