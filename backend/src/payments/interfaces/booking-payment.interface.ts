import { PayableBooking } from '../payment-eligibility';
import { BookingType } from '../schemas/payment.schema';

export type BookingPaymentTerms = Pick<
  PayableBooking,
  'amountMinor' | 'currency'
>;

export interface BookingPaymentProvider {
  getPayableBooking(
    bookingType: 'flight' | 'hotel',
    bookingId: string,
    userId: string,
    lockForPayment?: boolean,
  ): Promise<PayableBooking | null>;

  confirmPaidBooking(
    bookingType: 'flight' | 'hotel',
    bookingId: string,
    paymentReference: string,
  ): Promise<void>;

  expireBookingHold(
    bookingType: 'flight' | 'hotel',
    bookingId: string,
  ): Promise<void>;

  getBookingForUser(
    bookingType: 'flight' | 'hotel',
    bookingId: string,
    userId: string,
  ): Promise<{ bookingId: string; userId: string } | null>;

  getBookingExpirationState(
    bookingType: 'flight' | 'hotel',
    bookingId: string,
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
