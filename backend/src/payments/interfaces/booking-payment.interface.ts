import { PayableBooking } from '../payment-eligibility';
import { BookingType } from '../schemas/payment.schema';

export type BookingPaymentTerms = Pick<
  PayableBooking,
  'amountMinor' | 'currency'
> & {
  /** FLT-27: the hold of the flight change the payment was opened for. */
  holdExpiresAt?: Date;
};

export type PayableBookingType = 'flight' | 'hotel' | 'flight_change';

export interface BookingPaymentProvider {
  getPayableBooking(
    bookingType: PayableBookingType,
    bookingId: string,
    userId: string,
    lockForPayment?: boolean,
  ): Promise<PayableBooking | null>;

  confirmPaidBooking(
    bookingType: PayableBookingType,
    bookingId: string,
    paymentReference: string,
  ): Promise<void>;

  expireBookingHold(
    bookingType: PayableBookingType,
    bookingId: string,
  ): Promise<void>;

  getBookingForUser(
    bookingType: PayableBookingType,
    bookingId: string,
    userId: string,
  ): Promise<{ bookingId: string; userId: string } | null>;

  /** `paymentHoldExpiresAt` tells one flight change from a later one (FLT-27). */
  getBookingExpirationState(
    bookingType: PayableBookingType,
    bookingId: string,
    paymentHoldExpiresAt?: Date,
  ): Promise<{
    bookingId: string;
    status: string;
    holdExpiresAt: Date;
  } | null>;

  confirmPaidBookingAtomically(
    bookingType: BookingType,
    bookingId: string,
    stripePaymentIntentId: string,
    terms?: BookingPaymentTerms,
  ): Promise<BookingConfirmationOutcome>;
}

export const BOOKING_PAYMENT_PROVIDER = Symbol('BOOKING_PAYMENT_PROVIDER');

export type BookingConfirmationOutcome = 'confirmed' | 'expired';
