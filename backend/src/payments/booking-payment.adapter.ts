import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { BookingPaymentProvider } from './interfaces/booking-payment.interface';
import { PayableBooking } from './payment-eligibility';

@Injectable()
export class BookingPaymentAdapter implements BookingPaymentProvider {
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
