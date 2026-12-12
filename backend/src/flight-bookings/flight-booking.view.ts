import { Types } from 'mongoose';

import { FlightBookingStatus } from './flight-bookings.constants';
import { localTime } from './flight-booking.rules';
import type {
  BookedSegment,
  FlightBooking,
  FlightChangeRecord,
  Passenger,
} from './schemas/flight-booking.schema';

/**
 * How flight bookings are shown to their owner. Every time is returned both
 * as a UTC instant and as the local time at the airport (6.7: airport time
 * zones), so the client never converts time zones itself.
 */

export type StoredBooking = FlightBooking & { _id: Types.ObjectId };

export function flightConfirmationPath(bookingId: string): string {
  return `/flight-bookings/${bookingId}/confirmation`;
}

function segmentView(segment: BookedSegment) {
  return {
    flightId: segment.flightId.toString(),
    airline: { id: segment.airlineId.toString(), name: segment.airlineName },
    flightNumber: segment.flightNumber,
    cabinClass: segment.cabinClass,
    origin: segment.origin,
    destination: segment.destination,
    departureTime: segment.departureTime,
    arrivalTime: segment.arrivalTime,
    departureLocal: localTime(segment.departureTime, segment.origin.timeZone),
    arrivalLocal: localTime(segment.arrivalTime, segment.destination.timeZone),
    /** FLT-28: seats picked on this flight, by passenger index. */
    seats: [...(segment.seatAssignments ?? [])]
      .sort((a, b) => a.passengerIndex - b.passengerIndex)
      .map((a) => ({ passengerIndex: a.passengerIndex, seat: a.seat })),
  };
}

/** The airline policies the user must accept before paying (6.4). */
export function policiesView(segment: BookedSegment) {
  return {
    flightNumber: segment.flightNumber,
    baggage: segment.baggage,
    cancellationTiers: [...segment.cancellationTiers].sort(
      (a, b) => b.hoursBeforeDeparture - a.hoursBeforeDeparture,
    ),
  };
}

/** FLT-21: the booking summary (price breakdown) shown before payment. */
export function priceView(booking: StoredBooking) {
  return {
    currency: booking.currency,
    segments: booking.segments.map((segment) => ({
      flightNumber: segment.flightNumber,
      cabinClass: segment.cabinClass,
      farePerPassenger: segment.fares,
      fareTotal: segment.fareTotal,
      extraBagPrice: segment.baggage.extraBagPrice,
      baggageTotal: segment.baggageTotal,
    })),
    fareTotal: booking.fareTotal,
    baggageTotal: booking.baggageTotal,
    totalPrice: booking.totalPrice,
  };
}

function passengerView(passenger: Passenger) {
  return {
    type: passenger.type,
    firstName: passenger.firstName,
    lastName: passenger.lastName,
    dateOfBirth: passenger.dateOfBirth.toISOString().slice(0, 10),
    nationality: passenger.nationality,
    passportNumber: passenger.passportNumber ?? null,
    passportExpiry: passenger.passportExpiry
      ? passenger.passportExpiry.toISOString().slice(0, 10)
      : null,
    extraBags: passenger.extraBags,
    extraBagsWeightKg: passenger.extraBagsWeightKg ?? null,
    ticketNumber: passenger.ticketNumber ?? null,
  };
}

/** What the user still has to do with this booking. */
function nextStep(booking: StoredBooking): string | null {
  if (activeChange(booking)) {
    return 'Pay the fare difference before the flight change expires';
  }
  if (booking.status !== FlightBookingStatus.PENDING_PAYMENT) return null;
  return booking.detailsSubmittedAt
    ? 'Pay before the hold expires'
    : 'Submit passenger details with POST /api/flight-bookings';
}

/** FLT-27: a flight change still waiting for its fare difference. */
function activeChange(booking: StoredBooking) {
  const pending = booking.pendingChange;
  return booking.status === FlightBookingStatus.CONFIRMED &&
    pending &&
    pending.expiresAt > new Date()
    ? pending
    : null;
}

function pendingChangeView(booking: StoredBooking) {
  const pending = activeChange(booking);

  if (!pending) return null;
  return {
    leg: pending.segmentIndex === 1 ? 'return' : 'outbound',
    replaces: booking.segments[pending.segmentIndex].flightNumber,
    newFlight: segmentView(pending.segment),
    policies: policiesView(pending.segment),
    newPrice: {
      fareTotal: pending.segment.fareTotal,
      baggageTotal: pending.segment.baggageTotal,
    },
    amountDue: pending.amountDue,
    currency: booking.currency,
    expiresAt: pending.expiresAt,
  };
}

/** FLT-27: the flight changes applied to the booking, oldest first. */
function changeView(change: FlightChangeRecord) {
  const flight = (info: FlightChangeRecord['from']) => ({
    flightId: info.flightId.toString(),
    flightNumber: info.flightNumber,
    cabinClass: info.cabinClass,
    departureTime: info.departureTime,
    total: info.total,
  });
  return {
    changedAt: change.changedAt,
    leg: change.segmentIndex === 1 ? 'return' : 'outbound',
    from: flight(change.from),
    to: flight(change.to),
    priceDifference: change.priceDifference,
    refundAmount: change.refundAmount,
    refundStatus: change.refundStatus,
    refundId: change.refundId ?? null,
  };
}

/** One row of "my bookings" (FLT-25). */
export function summaryView(booking: StoredBooking) {
  const first = booking.segments[0];
  const last = booking.segments[booking.segments.length - 1];
  return {
    id: booking._id.toString(),
    bookingReference: booking.bookingReference ?? null,
    status: booking.status,
    tripType: booking.segments.length === 2 ? 'round-trip' : 'one-way',
    route: `${first.origin.iata} - ${first.destination.iata}`,
    flightNumbers: booking.segments.map((s) => s.flightNumber),
    // FLT-25: the list shows the cabin of each leg.
    cabinClasses: booking.segments.map((s) => s.cabinClass),
    departureTime: booking.departureTime,
    departureLocal: localTime(first.departureTime, first.origin.timeZone),
    returnDepartureLocal:
      booking.segments.length === 2
        ? localTime(last.departureTime, last.origin.timeZone)
        : null,
    passengerCounts: booking.passengerCounts,
    totalPrice: booking.totalPrice,
    currency: booking.currency,
    holdExpiresAt:
      booking.status === FlightBookingStatus.PENDING_PAYMENT
        ? booking.holdExpiresAt
        : null,
    createdAt: booking.createdAt,
  };
}

/** Full booking (FLT-25 detail, and the response of most actions). */
export function detailView(booking: StoredBooking) {
  const id = booking._id.toString();
  return {
    id,
    confirmationPath: flightConfirmationPath(id),
    bookingReference: booking.bookingReference ?? null,
    status: booking.status,
    tripType: booking.segments.length === 2 ? 'round-trip' : 'one-way',
    segments: booking.segments.map(segmentView),
    passengerCounts: booking.passengerCounts,
    passengers: booking.passengers.map(passengerView),
    price: priceView(booking),
    policies: booking.segments.map(policiesView),
    holdExpiresAt:
      booking.status === FlightBookingStatus.PENDING_PAYMENT
        ? booking.holdExpiresAt
        : null,
    detailsSubmittedAt: booking.detailsSubmittedAt,
    policiesAcceptedAt: booking.policiesAcceptedAt,
    nextStep: nextStep(booking),
    pendingChange: pendingChangeView(booking),
    changes: (booking.changes ?? []).map(changeView),
    confirmedAt: booking.confirmedAt ?? null,
    cancellation:
      booking.status === FlightBookingStatus.CANCELLED
        ? {
            cancelledAt: booking.cancelledAt ?? null,
            cancelledBy: booking.cancelledBy ?? null,
            reason: booking.cancellationReason ?? null,
            refundPercentage: booking.refundPercentage ?? 0,
            refundAmount: booking.refundAmount ?? 0,
            refundStatus: booking.refundStatus,
            refundId: booking.refundId ?? null,
          }
        : null,
    createdAt: booking.createdAt,
  };
}

/** FLT-23: the e-ticket of a Confirmed (or flown) booking. */
export function eTicketView(booking: StoredBooking) {
  return {
    bookingReference: booking.bookingReference,
    status: booking.status,
    issuedAt: booking.confirmedAt,
    passengers: booking.passengers.map((p) => ({
      name: `${p.firstName} ${p.lastName}`,
      type: p.type,
      ticketNumber: p.ticketNumber,
      extraBags: p.extraBags,
      extraBagsWeightKg: p.extraBagsWeightKg ?? null,
    })),
    flights: booking.segments.map((segment) => ({
      ...segmentView(segment),
      baggageAllowance: {
        includedBags: segment.baggage.includedBags,
        maxKgPerBag: segment.baggage.maxKgPerBag,
      },
    })),
    totalPaid: booking.totalPrice,
    currency: booking.currency,
  };
}

export type FlightTicket = ReturnType<typeof eTicketView>;
