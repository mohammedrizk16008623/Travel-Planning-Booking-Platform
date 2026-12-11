import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { PLATFORM_CURRENCY } from '../itineraries/common/platform-currency';
import type { BookingPaymentTerms } from '../payments/interfaces/booking-payment.interface';
import {
  assertPaymentEligible,
  type PayableBooking,
} from '../payments/payment-eligibility';
import {
  normalizeBookingCurrency,
  toStripeMinorUnits,
} from '../payments/stripe-booking-money';
import { FlightBookingStatus } from './flight-bookings.constants';
import { FlightBookingsService } from './flight-bookings.service';
import {
  FlightBooking,
  FlightBookingDocument,
} from './schemas/flight-booking.schema';

/**
 * The flight half of the payments module's BookingPaymentProvider (PAY-01,
 * docs/api/booking-payment-contract.md), for `bookingType === 'flight'`.
 * Each method has the same meaning as the provider method of the same name
 * without the booking type, so the payments adapter can delegate to it:
 *
 *   if (bookingType === 'flight') return this.flights.getPayableBooking(id, userId);
 *
 * Ownership, status and hold checks stay in the payments module
 * (assertPaymentEligible); this class only reports the booking's state.
 */
@Injectable()
export class FlightBookingPayments {
  constructor(
    @InjectModel(FlightBooking.name)
    private readonly bookingModel: Model<FlightBookingDocument>,
    private readonly bookings: FlightBookingsService,
  ) {}

  /** The booking as payments sees it, or null if it is not the user's. */
  async getPayableBooking(
    bookingId: string,
    userId: string,
    lockForPayment = false,
  ): Promise<PayableBooking | null> {
    const booking = await this.findForUser(bookingId, userId);
    if (!booking) return null;
    if (booking.status === FlightBookingStatus.PENDING_PAYMENT) {
      await this.bookings.assertActiveAirlines(booking.segments);
    }
    // Same conversion and currency check as hotel bookings (PAY-01).
    const currency = normalizeBookingCurrency(booking.currency);
    const payable: PayableBooking = {
      bookingId: booking._id.toString(),
      userId: booking.userId.toString(),
      status: booking.status,
      holdExpiresAt: booking.holdExpiresAt as Date,
      // Set by POST /api/flight-bookings together with the passenger
      // details (FLT-19), so payment also requires the details.
      policiesAcceptedAt: booking.policiesAcceptedAt ?? null,
      amountMinor: toStripeMinorUnits(booking.totalPrice, currency),
      currency,
    };
    // Only platform-currency bookings can start a new checkout.
    if (lockForPayment && currency === PLATFORM_CURRENCY) {
      assertPaymentEligible(payable, userId);
      // FLT-19, FLT-21: policies can be accepted on their own (PAY-02), but
      // a ticket needs every passenger, so checkout waits for the details.
      // Locking checkout first would leave a booking nobody can finish.
      if (!booking.detailsSubmittedAt || booking.passengers.length === 0) {
        throw new BadRequestException(
          "Add every passenger's details before paying for this booking.",
        );
      }
      // Compare the terms read above in the same write that locks checkout.
      // A concurrent passenger edit either commits first or sees the lock.
      const result = await this.bookingModel
        .updateOne(
          {
            _id: booking._id,
            userId: booking.userId,
            status: FlightBookingStatus.PENDING_PAYMENT,
            holdExpiresAt: { $gt: new Date() },
            detailsSubmittedAt: booking.detailsSubmittedAt,
            policiesAcceptedAt: booking.policiesAcceptedAt,
            totalPrice: booking.totalPrice,
            currency: booking.currency,
          },
          {
            $set: { paymentStartedAt: booking.paymentStartedAt ?? new Date() },
          },
        )
        .exec();
      if (result.matchedCount !== 1) {
        throw new ConflictException('Booking payment details have changed');
      }
    }
    return payable;
  }

  /** Ownership only, whatever the booking's status. */
  async getBookingForUser(
    bookingId: string,
    userId: string,
  ): Promise<{ bookingId: string; userId: string } | null> {
    const booking = await this.findForUser(bookingId, userId);
    return booking
      ? { bookingId: booking._id.toString(), userId: booking.userId.toString() }
      : null;
  }

  /** Expires the hold if its time has passed, then reports its state. */
  async getBookingExpirationState(bookingId: string): Promise<{
    bookingId: string;
    status: string;
    holdExpiresAt: Date;
  } | null> {
    if (!Types.ObjectId.isValid(bookingId)) return null;
    await this.expireBookingHold(bookingId);
    const booking = await this.bookingModel
      .findById(bookingId)
      .select('status holdExpiresAt')
      .lean()
      .exec();
    if (!booking?.holdExpiresAt) return null;
    return {
      bookingId: booking._id.toString(),
      status: booking.status,
      holdExpiresAt: booking.holdExpiresAt,
    };
  }

  /**
   * Pending Payment -> Expired once the hold has passed, releasing the
   * seats. A hold still running is left alone.
   */
  async expireBookingHold(bookingId: string): Promise<void> {
    if (!Types.ObjectId.isValid(bookingId)) return;
    const booking = await this.bookingModel
      .findById(bookingId)
      .select('status holdExpiresAt')
      .lean()
      .exec();
    if (
      booking?.status === FlightBookingStatus.PENDING_PAYMENT &&
      booking.holdExpiresAt &&
      booking.holdExpiresAt <= new Date()
    ) {
      await this.bookings.releaseHold(bookingId);
    }
  }

  /**
   * Confirms the booking for a verified Stripe payment. The existing
   * 'expired' outcome also covers a charge whose terms no longer match.
   * Payments refunds a charge when the booking cannot be confirmed.
   */
  async confirmPaidBookingAtomically(
    bookingId: string,
    paymentIntentId: string,
    terms?: BookingPaymentTerms,
  ): Promise<'confirmed' | 'expired'> {
    try {
      await this.bookings.confirmPayment(bookingId, paymentIntentId, terms);
      return 'confirmed';
    } catch (error) {
      if (error instanceof ConflictException) return 'expired';
      throw error;
    }
  }

  async confirmPaidBooking(
    bookingId: string,
    paymentReference: string,
  ): Promise<void> {
    const outcome = await this.confirmPaidBookingAtomically(
      bookingId,
      paymentReference,
    );
    if (outcome !== 'confirmed') {
      throw new ConflictException('Booking cannot be confirmed');
    }
  }

  private async findForUser(bookingId: string, userId: string) {
    if (!Types.ObjectId.isValid(bookingId) || !Types.ObjectId.isValid(userId)) {
      return null;
    }
    return this.bookingModel
      .findOne({
        _id: new Types.ObjectId(bookingId),
        userId: new Types.ObjectId(userId),
      })
      .lean()
      .exec();
  }
}
