import { PayableBooking } from '../payment-eligibility';

export interface BookingPaymentProvider {
  getPayableBooking(
    bookingType: 'flight' | 'hotel',
    bookingId: string,
    userId: string,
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
}

export const BOOKING_PAYMENT_PROVIDER = Symbol('BOOKING_PAYMENT_PROVIDER');
