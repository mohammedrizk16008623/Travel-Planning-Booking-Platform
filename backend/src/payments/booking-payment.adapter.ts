import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { FlightBookingPayments } from '../flight-bookings/flight-booking-payments';
import { FlightChangeService } from '../flight-bookings/flight-change.service';
import { HotelBookingsService } from '../hotel-bookings/hotel-bookings.service';
import {
  HotelBooking,
  HotelBookingDocument,
} from '../hotel-bookings/schemas/hotel-booking.schema';
import { Hotel } from '../hotels/schemas/hotel.schema';

import {
  BookingConfirmationOutcome,
  BookingPaymentTerms,
  BookingPaymentProvider,
  PayableBookingType,
} from './interfaces/booking-payment.interface';
import { PayableBooking } from './payment-eligibility';
import {
  normalizeBookingCurrency,
  toStripeMinorUnits,
} from './stripe-booking-money';
import { HotelBookingStatus } from '../hotel-bookings/hotel-bookings.constants';

type SupportedBookingType = PayableBookingType;

@Injectable()
export class BookingPaymentAdapter implements BookingPaymentProvider {
  constructor(
    @InjectModel(HotelBooking.name)
    private readonly bookingModel: Model<HotelBookingDocument>,

    @InjectModel(Hotel.name)
    private readonly hotelModel: Model<Hotel>,

    private readonly hotelBookingsService: HotelBookingsService,

    // Flight bookings (FLT-21) answer the same questions for 'flight'.
    private readonly flightBookings: FlightBookingPayments,

    // A dearer flight change (FLT-27) does so for 'flight_change'.
    private readonly flightChanges: FlightChangeService,
  ) {}

  private assertHotelBooking(type: SupportedBookingType): void {
    if (type !== 'hotel') {
      throw new ServiceUnavailableException(
        'Flight booking payments are not integrated yet',
      );
    }
  }

  private validIds(bookingId: string, userId?: string): boolean {
    return (
      Types.ObjectId.isValid(bookingId) &&
      (userId === undefined || Types.ObjectId.isValid(userId))
    );
  }

  async getBookingForUser(
    bookingType: SupportedBookingType,
    bookingId: string,
    userId: string,
  ): Promise<{ bookingId: string; userId: string } | null> {
    if (bookingType === 'flight' || bookingType === 'flight_change') {
      return this.flightBookings.getBookingForUser(bookingId, userId);
    }
    this.assertHotelBooking(bookingType);

    if (!this.validIds(bookingId, userId)) {
      return null;
    }

    // Historical ownership lookup intentionally does not
    // require the booking to remain Pending Payment.
    const booking = await this.bookingModel
      .findOne({
        _id: new Types.ObjectId(bookingId),
        userId: new Types.ObjectId(userId),
      })
      .exec();

    if (!booking) return null;

    return {
      bookingId: booking._id.toString(),
      userId: booking.userId.toString(),
    };
  }

  async getPayableBooking(
    bookingType: SupportedBookingType,
    bookingId: string,
    userId: string,
    lockForPayment = false,
  ): Promise<PayableBooking | null> {
    if (bookingType === 'flight') {
      return this.flightBookings.getPayableBooking(
        bookingId,
        userId,
        lockForPayment,
      );
    }
    if (bookingType === 'flight_change') {
      return this.payableChange(bookingId, userId);
    }
    this.assertHotelBooking(bookingType);

    if (!this.validIds(bookingId, userId)) {
      return null;
    }

    const booking = await this.bookingModel
      .findOne({
        _id: new Types.ObjectId(bookingId),
        userId: new Types.ObjectId(userId),
      })
      .exec();

    if (!booking) return null;

    const currency = normalizeBookingCurrency(booking.currency);

    // Ensure the customer accepted the same policy version
    // associated with this hotel booking.
    if (booking.policiesAcceptedAt) {
      const hotel = await this.hotelModel.findById(booking.hotelId).exec();

      if (!hotel) {
        throw new ConflictException('Booking hotel no longer exists');
      }
      if (!hotel.isActive) {
        throw new ConflictException(
          'The hotel is inactive and cannot take new payments.',
        );
      }

      const currentVersion = hotel.policy?.updatedAt;
      const acceptedVersion = booking.acceptedPolicyUpdatedAt;

      if (
        !(currentVersion instanceof Date) ||
        !(acceptedVersion instanceof Date) ||
        currentVersion.getTime() !== acceptedVersion.getTime()
      ) {
        throw new ConflictException(
          'Hotel policies changed; create a new booking',
        );
      }
    }

    return {
      bookingId: booking._id.toString(),
      userId: booking.userId.toString(),
      status: booking.status,
      holdExpiresAt: booking.holdExpiresAt as Date,
      policiesAcceptedAt: booking.policiesAcceptedAt ?? null,
      amountMinor: toStripeMinorUnits(booking.totalPrice, currency),
      currency,
    };
  }

  /** FLT-27: the fare difference of the pending change, as a payable hold. */
  private async payableChange(
    bookingId: string,
    userId: string,
  ): Promise<PayableBooking | null> {
    if (!(await this.flightBookings.getBookingForUser(bookingId, userId))) {
      return null;
    }
    const change = await this.flightChanges.getChangePayable(userId, bookingId);
    const currency = normalizeBookingCurrency(change.currency);
    return {
      bookingId: change.bookingId,
      userId,
      status: HotelBookingStatus.PENDING_PAYMENT,
      holdExpiresAt: change.expiresAt,
      // The change itself is refused unless the policies are accepted.
      policiesAcceptedAt: change.policiesAcceptedAt,
      amountMinor: toStripeMinorUnits(change.amount, currency),
      currency,
    };
  }

  async getBookingExpirationState(
    bookingType: SupportedBookingType,
    bookingId: string,
    paymentHoldExpiresAt?: Date,
  ): Promise<{
    bookingId: string;
    status: string;
    holdExpiresAt: Date;
  } | null> {
    if (bookingType === 'flight') {
      return this.flightBookings.getBookingExpirationState(bookingId);
    }
    if (bookingType === 'flight_change') {
      return this.flightChanges.getChangeExpirationState(
        bookingId,
        paymentHoldExpiresAt,
      );
    }
    this.assertHotelBooking(bookingType);

    if (!this.validIds(bookingId)) {
      return null;
    }

    // Resolve an elapsed pending hold before returning its state.
    await this.expireBookingHold(bookingType, bookingId);

    const booking = await this.bookingModel.findById(bookingId).exec();

    if (!booking || !booking.holdExpiresAt) {
      return null;
    }

    return {
      bookingId: booking._id.toString(),
      status: booking.status,
      holdExpiresAt: booking.holdExpiresAt,
    };
  }

  async expireBookingHold(
    bookingType: SupportedBookingType,
    bookingId: string,
  ): Promise<void> {
    if (bookingType === 'flight') {
      return this.flightBookings.expireBookingHold(bookingId);
    }
    // An unpaid change lapses on its own; the booking itself never expires.
    if (bookingType === 'flight_change') return;
    this.assertHotelBooking(bookingType);

    if (!this.validIds(bookingId)) {
      return;
    }

    await this.bookingModel.updateOne(
      {
        _id: bookingId,
        status: HotelBookingStatus.PENDING_PAYMENT,
        holdExpiresAt: { $lte: new Date() },
      },
      {
        $set: {
          status: HotelBookingStatus.EXPIRED,
        },
      },
    );
  }

  async confirmPaidBookingAtomically(
    bookingType: SupportedBookingType,
    bookingId: string,
    stripePaymentIntentId: string,
    terms?: BookingPaymentTerms,
  ): Promise<BookingConfirmationOutcome> {
    if (bookingType === 'flight') {
      return this.flightBookings.confirmPaidBookingAtomically(
        bookingId,
        stripePaymentIntentId,
        terms,
      );
    }
    if (bookingType === 'flight_change') {
      try {
        await this.flightChanges.confirmChangePayment(
          bookingId,
          stripePaymentIntentId,
          terms,
        );
        return 'confirmed';
      } catch (error) {
        // The change lapsed or was replaced: payments refunds the charge.
        if (error instanceof ConflictException) return 'expired';
        throw error;
      }
    }
    this.assertHotelBooking(bookingType);

    return this.hotelBookingsService.confirmPaymentForStripe(
      bookingId,
      stripePaymentIntentId,
    );
  }

  async confirmPaidBooking(
    bookingType: SupportedBookingType,
    bookingId: string,
    paymentReference: string,
  ): Promise<void> {
    const result = await this.confirmPaidBookingAtomically(
      bookingType,
      bookingId,
      paymentReference,
    );

    if (result !== 'confirmed') {
      throw new ConflictException('Booking cannot be confirmed');
    }
  }
}
