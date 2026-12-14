import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { FlightNotifier } from './flight-notifier';
import { ChangeFlightDto, ChangeLeg } from './dto/change-flight.dto';
import {
  FLIGHT_REFUND_PORT,
  FlightBookingStatus,
  HOLD_MINUTES,
} from './flight-bookings.constants';
import type { RefundPort } from './flight-bookings.constants';
import type { BookingPaymentTerms } from '../payments/interfaces/booking-payment.interface';
import { toStripeMinorUnits } from '../payments/stripe-booking-money';
import {
  cabinKeys,
  FlightBookingsService,
  refundOnConflict,
} from './flight-bookings.service';
import {
  ageOn,
  localDate,
  extraBagsOverweight,
  passengerTypeForAge,
  round2,
  toObjectId,
  seatsLeftMessage,
} from './flight-booking.rules';
import { detailView, StoredBooking } from './flight-booking.view';
import {
  BookedSegment,
  ChangedFlightInfo,
  FlightBooking,
  FlightBookingDocument,
  FlightChangeRecord,
} from './schemas/flight-booking.schema';

const HOLD_MS = HOLD_MINUTES * 60 * 1000;

function legName(index: number) {
  return index === 1 ? ChangeLeg.RETURN : ChangeLeg.OUTBOUND;
}

function segmentTotal(segment: BookedSegment) {
  return round2(segment.fareTotal + segment.baggageTotal);
}

function flightInfo(segment: BookedSegment): ChangedFlightInfo {
  return {
    flightId: segment.flightId,
    flightNumber: segment.flightNumber,
    cabinClass: segment.cabinClass,
    departureTime: segment.departureTime,
    total: segmentTotal(segment),
  };
}

/**
 * FLT-27 (optional): change one flight of a Confirmed booking.
 *
 * Rules (the brief gives only the endpoint; see the PR for the assumptions):
 * - the user's own Confirmed booking; the flight being replaced must not
 *   depart within the next HOLD_MINUTES;
 * - the new flight: same airline, same departure and arrival airports, same
 *   currency, bookable, and a round trip must still return after the
 *   outbound flight lands; any cabin (defaults to the current one);
 * - every passenger must still fit: passenger type by age on the new date,
 *   passport valid to the end of the trip, extra bags within the new
 *   cabin's limit (the same extra bags are carried over and priced at the
 *   new flight's rate);
 * - price: the new flight's fares and bags minus what was paid for the old
 *   one. No change fee (no airline change-fee policy exists in the system).
 *   - cheaper or equal: applied at once, the difference is refunded;
 *   - dearer: the new seats are held for HOLD_MINUTES and the change is
 *     applied only when the payments module confirms the difference was
 *     paid (confirmChangePayment). The booking keeps its current flight
 *     until then.
 * Seats are checked under the same cabin lock as FLT-22 holds, so a change
 * can never oversell a cabin.
 */
@Injectable()
export class FlightChangeService {
  private readonly logger = new Logger(FlightChangeService.name);

  constructor(
    @InjectModel(FlightBooking.name)
    private readonly bookingModel: Model<FlightBookingDocument>,
    private readonly bookings: FlightBookingsService,
    private readonly notifications: FlightNotifier,
    @Optional()
    @Inject(FLIGHT_REFUND_PORT)
    private readonly refunds?: RefundPort,
  ) {}

  /** PATCH /api/flight-bookings/:id/change-flight */
  async changeFlight(userId: string, bookingId: string, dto: ChangeFlightDto) {
    const catalog = this.bookings.requireCatalog();
    await this.bookings.syncLifecycle();
    const booking = await this.bookings.findOwned(userId, bookingId);

    if (booking.status !== FlightBookingStatus.CONFIRMED) {
      throw new BadRequestException(
        `Only Confirmed bookings can be changed (this one is ${booking.status}).`,
      );
    }
    const index = dto.leg === ChangeLeg.RETURN ? 1 : 0;
    if (index >= booking.segments.length) {
      throw new BadRequestException(
        'This is a one-way booking: it has no return flight to change.',
      );
    }
    const current = booking.segments[index];
    const now = new Date();
    if (current.departureTime.getTime() <= now.getTime() + HOLD_MS) {
      throw new BadRequestException(
        `Flight ${current.flightNumber} has departed or departs too soon to be changed.`,
      );
    }

    const flight = await catalog.findFlightForBooking(dto.newFlightId);
    if (!flight) {
      throw new NotFoundException(`Flight ${dto.newFlightId} not found.`);
    }
    const cabinClass = dto.cabinClass ?? current.cabinClass;
    if (
      flight.id === current.flightId.toString() &&
      cabinClass === current.cabinClass
    ) {
      throw new BadRequestException(
        'The booking is already on this flight and cabin.',
      );
    }
    if (flight.airline.id !== current.airlineId.toString()) {
      throw new BadRequestException(
        `A booking can only be moved to another ${current.airlineName} flight.`,
      );
    }
    if (
      flight.origin.iata !== current.origin.iata ||
      flight.destination.iata !== current.destination.iata
    ) {
      throw new BadRequestException(
        `The new flight must fly ${current.origin.iata} - ${current.destination.iata}, like the flight it replaces.`,
      );
    }
    if (flight.currency !== booking.currency) {
      throw new BadRequestException(
        `The new flight is priced in ${flight.currency}, but this booking is in ${booking.currency}.`,
      );
    }

    // Price the new flight for the same passengers and extra bags.
    const replacement = this.bookings.snapshotSegment(
      flight,
      cabinClass,
      now,
      booking.passengerCounts,
    );
    const extraBags = booking.passengers.reduce(
      (sum, p) => sum + p.extraBags,
      0,
    );
    replacement.baggageTotal = round2(
      extraBags * replacement.baggage.extraBagPrice,
    );
    const segments = booking.segments.map((s, i) =>
      i === index ? replacement : s,
    );
    this.bookings.assertRoute(segments);
    this.assertPassengersFit(booking, segments);

    const difference = round2(
      segmentTotal(replacement) - segmentTotal(current),
    );
    const capacity = flight.cabins.find(
      (c) => c.cabinClass === cabinClass,
    )!.capacity;

    const newKey = `${flight.id}:${cabinClass}`;
    const saved = await this.bookings.withCabinLocks(
      [newKey],
      async (session) => {
        const taken = await this.bookings.seatsTaken(
          flight.id,
          cabinClass,
          session,
          booking._id,
        );
        const left = Math.max(0, capacity - taken);
        if (left < booking.seats) {
          throw new ConflictException(
            `${seatsLeftMessage(left, cabinClass, flight.flightNumber)}; the booking was not changed.`,
          );
        }
        const update =
          difference > 0
            ? {
                pendingChange: {
                  segmentIndex: index,
                  segment: replacement,
                  amountDue: difference,
                  requestedAt: now,
                  expiresAt: new Date(now.getTime() + HOLD_MS),
                },
              }
            : this.appliedFields(booking, index, replacement, now, {
                acceptedAt: now,
              });
        const updated = await this.bookingModel
          .findOneAndUpdate(
            this.unchanged(booking, index),
            { $set: update },
            { new: true, session },
          )
          .lean()
          .exec();
        // The new flight's counters, in the same transaction.
        if (updated) {
          await this.bookings.syncSeatCounters(
            [newKey],
            session,
            updated.pendingChange?.expiresAt ?? new Date(),
          );
        }
        return updated;
      },
    );
    if (!saved) {
      throw new ConflictException(
        'The booking was changed or cancelled meanwhile. Please reload it and try again.',
      );
    }

    if (difference > 0) {
      const pending = saved.pendingChange!;
      return {
        result: 'awaiting_payment' as const,
        amountDue: pending.amountDue,
        refundAmount: 0,
        currency: saved.currency,
        expiresAt: pending.expiresAt,
        booking: detailView(saved),
      };
    }

    // Applied at once: the old flight's seats are free again.
    await this.bookings.refreshSeatCounters(cabinKeys({ segments: [current] }));
    let result = saved as StoredBooking;
    if (difference < 0) result = await this.refundDifference(result);
    await this.notifyChanged(result);
    return {
      result: 'changed' as const,
      amountDue: 0,
      refundAmount: -difference,
      currency: result.currency,
      expiresAt: null,
      booking: detailView(result),
    };
  }

  // ==========================================================================
  // Payments (PAY-01, owned by the payments teammate): call these
  // ==========================================================================

  /** What to charge for the user's pending flight change. */
  async getChangePayable(userId: string, bookingId: string) {
    const booking = await this.bookings.findOwned(userId, bookingId);
    const pending = booking.pendingChange;
    if (
      booking.status !== FlightBookingStatus.CONFIRMED ||
      !pending ||
      pending.expiresAt <= new Date()
    ) {
      throw new ConflictException(
        'There is no flight change awaiting payment on this booking.',
      );
    }
    // Checked again when it is paid; here it saves a charge and its refund.
    await this.assertStillBookable(pending.segment, 'choose another flight.');
    return {
      bookingId: booking._id.toString(),
      purpose: 'flight_change' as const,
      amount: pending.amountDue,
      currency: booking.currency,
      expiresAt: pending.expiresAt,
      policiesAcceptedAt: pending.requestedAt,
      description: `Flight change ${booking.bookingReference}: ${booking.segments[pending.segmentIndex].flightNumber} to ${pending.segment.flightNumber}`,
    };
  }

  /**
   * Whether a payment opened for the change held until `holdExpiresAt` may
   * still complete. A change that lapsed, was replaced by another one or went
   * with its cancelled booking is over, so its payment can be closed.
   */
  async getChangeExpirationState(bookingId: string, holdExpiresAt?: Date) {
    const booking = await this.bookingModel
      .findById(toObjectId(bookingId, 'booking id'))
      .select('status pendingChange')
      .lean()
      .exec();
    if (!booking) return null;
    const now = new Date();
    const pending = booking.pendingChange;
    const waiting =
      booking.status === FlightBookingStatus.CONFIRMED &&
      pending &&
      pending.expiresAt > now &&
      pending.expiresAt.getTime() === holdExpiresAt?.getTime();
    return {
      bookingId: booking._id.toString(),
      status: waiting
        ? FlightBookingStatus.PENDING_PAYMENT
        : FlightBookingStatus.EXPIRED,
      holdExpiresAt: waiting ? pending.expiresAt : now,
    };
  }

  /**
   * Called by the payments module once the fare difference is paid: applies
   * the pending change. Safe to call twice with the same paymentId. Throws
   * 409 if the change hold expired, the payment was for another change or
   * amount, the booking was cancelled or the new flight can no longer be
   * booked: the payments module must then refund.
   */
  async confirmChangePayment(
    bookingId: string,
    paymentId?: string,
    terms?: BookingPaymentTerms,
  ) {
    const _id = toObjectId(bookingId, 'booking id');
    const booking = (await this.bookingModel
      .findById(_id)
      .lean()
      .exec()) as StoredBooking | null;
    if (!booking) throw new NotFoundException('Booking not found.');

    const alreadyApplied = (b: StoredBooking) =>
      Boolean(paymentId) &&
      (b.changes ?? []).some((c) => c.paymentId === paymentId);
    // First, so that a late retry never applies a newer change for free.
    if (alreadyApplied(booking)) return detailView(booking);
    const pending = booking.pendingChange;
    if (!pending) {
      throw new ConflictException(
        'There is no flight change awaiting payment on this booking.',
      );
    }
    const now = new Date();
    if (
      booking.status !== FlightBookingStatus.CONFIRMED ||
      pending.expiresAt <= now
    ) {
      throw new ConflictException(
        'The flight change hold has expired or the booking is no longer Confirmed; the payment must be refunded.',
      );
    }
    if (
      terms &&
      (terms.currency !== booking.currency ||
        terms.amountMinor !==
          toStripeMinorUnits(pending.amountDue, booking.currency) ||
        (terms.holdExpiresAt &&
          terms.holdExpiresAt.getTime() !== pending.expiresAt.getTime()))
    ) {
      throw new ConflictException(
        'The payment was for another flight change; it must be refunded.',
      );
    }
    await this.assertStillBookable(
      pending.segment,
      'the payment must be refunded.',
    );

    const index = pending.segmentIndex;
    const targetKeys = cabinKeys({ segments: [pending.segment] });
    const applied = await this.bookings.withCabinLocks(
      targetKeys,
      async (session) => {
        const changedAt = new Date();
        const updated = await this.bookingModel
          .findOneAndUpdate(
            {
              ...this.unchanged(booking, index),
              'pendingChange.requestedAt': pending.requestedAt,
              'pendingChange.expiresAt': { $gt: changedAt },
            },
            {
              $set: this.appliedFields(
                booking,
                index,
                pending.segment,
                changedAt,
                {
                  acceptedAt: pending.requestedAt,
                  paymentId,
                },
              ),
            },
            { new: true, session },
          )
          .lean()
          .exec();
        if (updated) {
          await this.bookings
            .syncSeatCounters(targetKeys, session, new Date())
            .catch(refundOnConflict);
        }
        return updated;
      },
    );
    if (!applied) {
      const latest = (await this.bookingModel
        .findById(_id)
        .lean()
        .exec()) as StoredBooking | null;
      if (latest && alreadyApplied(latest)) return detailView(latest);
      throw new ConflictException(
        'The pending flight change was replaced, expired or cancelled; the payment must be refunded.',
      );
    }
    // The target cabin was updated in the transaction. Refresh the old cabin.
    await this.bookings.refreshSeatCounters(
      cabinKeys({ segments: [booking.segments[index]] }),
    );
    await this.notifyChanged(applied);
    return detailView(applied);
  }

  /**
   * Called by the payments module when paying the difference fails or is
   * abandoned: frees the held seats at once. False if nothing was pending.
   */
  async releaseChange(bookingId: string): Promise<boolean> {
    const _id = toObjectId(bookingId, 'booking id');
    const booking = await this.bookingModel
      .findOne({ _id, pendingChange: { $ne: null } })
      .select('pendingChange')
      .lean()
      .exec();
    const pending = booking?.pendingChange;
    if (!pending) return false;
    const result = await this.bookingModel.updateOne(
      { _id, 'pendingChange.requestedAt': pending.requestedAt },
      { $set: { pendingChange: null } },
    );
    if (result.modifiedCount !== 1) return false;
    await this.bookings.refreshSeatCounters(
      cabinKeys({ segments: [pending.segment] }),
    );
    return true;
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================

  /** 409 when the flight of a pending change was cancelled or has left. */
  private async assertStillBookable(segment: BookedSegment, then: string) {
    const flight = await this.bookings
      .requireCatalog()
      .findFlightForBooking(segment.flightId.toString());
    if (!flight || !flight.bookable || flight.departureTime <= new Date()) {
      throw new ConflictException(
        `Flight ${segment.flightNumber} can no longer be booked; ${then}`,
      );
    }
  }

  /** Matches only while the booking is Confirmed and still on its old flight. */
  private unchanged(booking: StoredBooking, index: number) {
    const current = booking.segments[index];
    return {
      _id: booking._id,
      status: FlightBookingStatus.CONFIRMED,
      [`segments.${index}.flightId`]: current.flightId,
      [`segments.${index}.cabinClass`]: current.cabinClass,
    };
  }

  /** Every field a change sets, history entry included. */
  private appliedFields(
    booking: StoredBooking,
    index: number,
    replacement: BookedSegment,
    now: Date,
    extra: { acceptedAt: Date; paymentId?: string },
  ) {
    const segments = booking.segments.map((s, i) =>
      i === index ? replacement : s,
    );
    const fareTotal = round2(segments.reduce((sum, s) => sum + s.fareTotal, 0));
    const baggageTotal = round2(
      segments.reduce((sum, s) => sum + s.baggageTotal, 0),
    );
    const from = flightInfo(booking.segments[index]);
    const to = flightInfo(replacement);
    const priceDifference = round2(to.total - from.total);
    const refundAmount = priceDifference < 0 ? -priceDifference : 0;
    const record: FlightChangeRecord = {
      changedAt: now,
      segmentIndex: index,
      from,
      to,
      priceDifference,
      ...(extra.paymentId ? { paymentId: extra.paymentId } : {}),
      refundAmount,
      refundStatus: refundAmount > 0 ? 'Pending' : 'None',
    };
    return {
      segments,
      flightIds: segments.map((s) => s.flightId),
      fareTotal,
      baggageTotal,
      totalPrice: round2(fareTotal + baggageTotal),
      departureTime: segments[0].departureTime,
      arrivalTime: segments[segments.length - 1].arrivalTime,
      policiesAcceptedAt: extra.acceptedAt,
      pendingChange: null,
      changes: [...(booking.changes ?? []), record],
    };
  }

  /** FLT-19 rules that depend on the flight dates and cabin. */
  private assertPassengersFit(
    booking: StoredBooking,
    segments: BookedSegment[],
  ) {
    const last = segments[segments.length - 1];
    const lastArrivalDate = localDate(
      last.arrivalTime,
      last.destination.timeZone,
    );
    booking.passengers.forEach((p, n) => {
      const label = `Passenger ${n + 1} (${p.firstName} ${p.lastName})`;
      const dateOfBirth = p.dateOfBirth.toISOString().slice(0, 10);
      for (const segment of segments) {
        const travelDate = localDate(
          segment.departureTime,
          segment.origin.timeZone,
        );
        const age = ageOn(dateOfBirth, travelDate);
        const actual = passengerTypeForAge(age);
        if (actual !== p.type) {
          throw new BadRequestException(
            `${label} would be ${age} on ${travelDate} (flight ${segment.flightNumber}) and so travel as ${actual}, not ${p.type}. Book a new trip instead.`,
          );
        }
        if (p.extraBags > segment.baggage.maxExtraBags) {
          throw new BadRequestException(
            `${label} has ${p.extraBags} extra bag(s), but flight ${segment.flightNumber} (${segment.cabinClass}) allows at most ${segment.baggage.maxExtraBags}.`,
          );
        }
        const overweight = extraBagsOverweight(
          p.extraBags,
          p.extraBagsWeightKg ?? 0,
          [segment],
        );
        if (overweight) {
          throw new BadRequestException(`${label}: ${overweight}`);
        }
      }
      if (
        p.passportExpiry &&
        p.passportExpiry.toISOString().slice(0, 10) <= lastArrivalDate
      ) {
        throw new BadRequestException(
          `${label}: the passport expires before the changed trip ends.`,
        );
      }
    });
  }

  /** PAY-03 if connected; otherwise the refund stays 'Pending'. */
  private async refundDifference(
    booking: StoredBooking,
  ): Promise<StoredBooking> {
    const at = booking.changes.length - 1;
    const record = booking.changes[at];
    if (!this.refunds || record.refundAmount <= 0) return booking;
    try {
      const result = await this.refunds.issueRefund({
        bookingId: booking._id.toString(),
        userId: booking.userId.toString(),
        amount: record.refundAmount,
        // A separate refund from a later cancellation of the same booking.
        reason: `change:${at}`,
      });
      const updated = await this.bookingModel
        .findOneAndUpdate(
          { _id: booking._id, [`changes.${at}.refundStatus`]: 'Pending' },
          {
            $set: {
              [`changes.${at}.refundStatus`]: result.status,
              ...(result.refundId
                ? { [`changes.${at}.refundId`]: result.refundId }
                : {}),
            },
          },
          { new: true },
        )
        .lean()
        .exec();
      const latest =
        updated ??
        (await this.bookingModel.findById(booking._id).lean().exec());
      return (latest as StoredBooking | null) ?? booking;
    } catch (error) {
      // The change stands; the refund stays 'Pending' for a retry.
      this.logger.warn(
        `Refund of a flight change failed for booking ${booking._id.toString()}: ${String(error)}`,
      );
      return booking;
    }
  }

  private async notifyChanged(booking: StoredBooking) {
    const change = booking.changes[booking.changes.length - 1];
    const segment = booking.segments[change.segmentIndex];
    const departs = localDate(segment.departureTime, segment.origin.timeZone);
    const money =
      change.refundAmount > 0
        ? ` A refund of ${change.refundAmount} ${booking.currency} is ${change.refundStatus.toLowerCase()}.`
        : change.priceDifference > 0
          ? ` You paid ${change.priceDifference} ${booking.currency} more.`
          : '';
    await this.notifications.notify(
      booking.userId.toString(),
      {
        type: 'flight_booking_changed',
        title: 'Flight changed',
        message: `Booking ${booking.bookingReference}: your ${legName(change.segmentIndex)} flight ${change.from.flightNumber} was changed to ${change.to.flightNumber} (${change.to.cabinClass}) on ${departs}.${money} Your e-ticket is updated.`,
        data: {
          bookingId: booking._id.toString(),
          bookingReference: booking.bookingReference,
        },
      },
      `flight_booking_changed:${booking._id.toString()}:${booking.changes.length}`,
    );
  }
}
