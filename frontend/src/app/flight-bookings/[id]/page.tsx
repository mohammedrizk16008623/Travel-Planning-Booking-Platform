
import Link from "next/link";
import { Suspense } from "react";

import { errorMessage } from "@/features/platform/errors";
import {
  requireUser,
  serverApi,
} from "@/features/platform/server";

import type {
  FlightBookingDetail,
} from "@/features/flight-bookings/types";
import { SeatSelector } from "@/features/flights/SeatSelector";

import {
  formatRefundMajor,
} from "@/features/refunds/types";

import {
  RefundStatus,
} from "@/features/refunds/RefundStatus";

import { ui } from "@/features/itineraries/ui";

type Params = Promise<{ id: string }>;

export default function FlightBookingDetailsPage({
  params,
}: {
  params: Params;
}) {
  return (
    <main className={ui.page}>
      <Suspense
        fallback={
          <p role="status">
            Loading flight booking...
          </p>
        }
      >
        <FlightBookingDetails params={params} />
      </Suspense>
    </main>
  );
}

async function FlightBookingDetails({
  params,
}: {
  params: Params;
}) {
  const { id } = await params;

  await requireUser(
    `/flight-bookings/${id}`,
    ["user"],
  );

  let booking: FlightBookingDetail;

  try {
    booking = await serverApi<FlightBookingDetail>(
      `/flight-bookings/${encodeURIComponent(id)}`,
    );
  } catch (error) {
    return (
      <div className="space-y-5">
        <Link
          href="/flight-bookings"
          className={ui.ghost}
        >
          Back to my flight bookings
        </Link>

        <p role="alert" className={ui.error}>
          {errorMessage(error)}
        </p>
      </div>
    );
  }

  const cancellation = booking.cancellation;

  return (
    <div className="space-y-8">
      <Link
        href="/flight-bookings?group=cancelled"
        className={ui.ghost}
      >
        Back to flight bookings
      </Link>

      {/* Booking summary */}
      <header className="panel space-y-4 p-6">
        <p className={ui.label}>
          Flight reservation
        </p>

        <h1 className={ui.title}>
          Booking details
        </h1>

        <div className="flex flex-wrap items-center gap-3">
          <span className="border border-navy bg-cream px-3 py-1 text-xs font-bold uppercase tracking-wider">
            {booking.status}
          </span>

          <span className="text-sm text-navy/70">
            {booking.tripType === "round-trip"
              ? "Round trip"
              : "One way"}
          </span>
        </div>

        {booking.bookingReference && (
          <p className="text-sm">
            Booking reference:{" "}
            <strong>
              {booking.bookingReference}
            </strong>
          </p>
        )}
      </header>

      {/* Flight segments */}
      <section className="space-y-5">
        <h2 className={ui.subtitle}>
          Your flights
        </h2>

        {booking.segments.map((segment, index) => (
          <div
            key={`${segment.flightId}-${index}`}
            className="panel space-y-4 p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className={ui.label}>
                  {index === 0
                    ? "Outbound flight"
                    : "Return flight"}
                </p>

                <h3 className="mt-2 font-display text-xl font-bold italic text-navy">
                  {segment.origin.iata}
                  {" → "}
                  {segment.destination.iata}
                </h3>
              </div>

              <span className="text-xs font-bold uppercase tracking-wider">
                {segment.cabinClass}
              </span>
            </div>

            <p className="font-semibold">
              {segment.airline.name}
              {" · "}
              {segment.flightNumber}
            </p>

            <div className="grid gap-4 border-t border-navy/20 pt-4 sm:grid-cols-2">
              <div>
                <p className={ui.label}>
                  Departure
                </p>

                <p className="mt-2 font-semibold">
                  {segment.departureLocal.date}
                </p>

                <p>
                  {segment.departureLocal.time}
                </p>

                <p className="text-xs text-navy/70">
                  {segment.departureLocal.timeZone}
                </p>
              </div>

              <div>
                <p className={ui.label}>
                  Arrival
                </p>

                <p className="mt-2 font-semibold">
                  {segment.arrivalLocal.date}
                </p>

                <p>
                  {segment.arrivalLocal.time}
                </p>

                <p className="text-xs text-navy/70">
                  {segment.arrivalLocal.timeZone}
                </p>
              </div>
            </div>
          </div>
        ))}
      </section>

      <SeatSelector bookingId={booking.id} legs={booking.tripType === "round-trip" ? ["outbound", "return"] : ["outbound"]} />

      {/* Original booking total */}
      <section className="panel space-y-3 p-5">
        <h2 className={ui.subtitle}>
          Payment summary
        </h2>

        <p className="text-sm text-navy/70">
          Original booking total
        </p>

        <p className="font-display text-2xl font-bold text-navy">
          {formatRefundMajor(
            booking.price.totalPrice,
            booking.price.currency,
          )}
        </p>
      </section>

      {/* Cancellation details */}
      {cancellation && (
        <section className="panel space-y-4 p-5">
          <h2 className={ui.subtitle}>
            Cancellation information
          </h2>

          <p className="text-sm text-navy/80">
            This flight booking was cancelled.
          </p>

          {cancellation.cancelledAt && (
            <p className="text-sm">
              Cancelled on:{" "}
              {new Date(
                cancellation.cancelledAt,
              ).toLocaleString("en-EG")}
            </p>
          )}

          {cancellation.reason && (
            <p className="text-sm">
              Reason: {cancellation.reason}
            </p>
          )}

          <p className="text-sm">
            Refund eligibility:{" "}
            {cancellation.refundPercentage}%
          </p>
        </section>
      )}

      {/* PAY-03 — Refund status */}
      {cancellation &&
        (cancellation.refundAmount > 0 ||
          cancellation.refundId !== null) && (
          <RefundStatus
            bookingType="flight"
            bookingId={booking.id}
            bookingReference={
              booking.bookingReference
            }
            currency={
              booking.price.currency
            }
            summary={{
              amount:
                cancellation.refundAmount,
              percentage:
                cancellation.refundPercentage,
              status:
                cancellation.refundStatus,
              refundId:
                cancellation.refundId,
            }}
          />
        )}

      {/* Cancellation with no refund */}
      {cancellation &&
        cancellation.refundAmount === 0 &&
        !cancellation.refundId && (
          <p
            role="status"
            className="panel p-5 text-sm text-navy"
          >
            No refund applies to this cancellation
            under the airline&apos;s cancellation policy.
          </p>
        )}
    </div>
  );
}
