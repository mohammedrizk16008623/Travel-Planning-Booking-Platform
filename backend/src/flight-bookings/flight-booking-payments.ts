import { ConflictException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import type { PayableBooking } from '../payments/payment-eligibility';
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
  ): Promise<PayableBooking | null> {
    const booking = await this.findForUser(bookingId, userId);
    if (!booking) return null;
    // Same conversion and currency check as hotel bookings (PAY-01).
    const currency = normalizeBookingCurrency(booking.currency);
    return {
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
   * Confirms the booking for a verified Stripe payment. 'expired' when it
   * can no longer be confirmed (hold ended or released): payments must then
   * refund the charge. Calling it again for a confirmed booking is safe.
   */
  async confirmPaidBookingAtomically(
    bookingId: string,
    paymentIntentId: string,
  ): Promise<'confirmed' | 'expired'> {
    try {
      await this.bookings.confirmPayment(bookingId, paymentIntentId);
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
