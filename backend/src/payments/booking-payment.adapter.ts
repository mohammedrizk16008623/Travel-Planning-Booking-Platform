import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { BookingPaymentProvider } from './interfaces/booking-payment.interface';
import { PayableBooking } from './payment-eligibility';

@Injectable()
export class BookingPaymentAdapter implements BookingPaymentProvider {
  getBookingForUser(): Promise<{
  bookingId: string;
  userId: string;
} | null> {
  return Promise.reject(
    new ServiceUnavailableException(
      'Booking payment integration is not configured',
    ),
  );
}
  getPayableBooking(): Promise<PayableBooking | null> {
    return Promise.reject(
      new ServiceUnavailableException(
        'Booking payment integration is not configured',
      ),
    );
  }

  confirmPaidBooking(): Promise<void> {
    return Promise.reject(
      new ServiceUnavailableException(
        'Booking payment integration is not configured',
      ),
    );
  }

  expireBookingHold(): Promise<void> {
    return Promise.reject(
      new ServiceUnavailableException(
        'Booking payment integration is not configured',
      ),
    );
  }
}
