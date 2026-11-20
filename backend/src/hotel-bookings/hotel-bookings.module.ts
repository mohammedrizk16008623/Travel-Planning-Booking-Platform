import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { HotelsModule } from '../hotels/hotels.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { NotificationsService } from '../notifications/notifications.service';
import { BookingType } from '../payments/schemas/payment.schema';
import { BookingRefundsService } from '../payments/refunds/booking-refunds.service';
import { RefundsModule } from '../payments/refunds/refunds.module';
import {
  HOTEL_NOTIFICATIONS_PORT,
  HOTEL_REFUND_PORT,
} from './hotel-bookings.constants';
import { HotelBookingsController } from './hotel-bookings.controller';
import { HotelBookingsService } from './hotel-bookings.service';
import { HotelModeratorReservationsController } from './hotel-moderator-reservations.controller';
import { HotelModeratorReservationsService } from './hotel-moderator-reservations.service';
import { HotelReservationsService } from './hotel-reservations.service';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';
import {
  HotelBooking,
  HotelBookingSchema,
} from './schemas/hotel-booking.schema';
import { Review, ReviewSchema } from './schemas/review.schema';

@Module({
  imports: [
    // PAY-03: refunds of cancelled reservations through Stripe.
    RefundsModule,
    // Shared JwtAuthGuard and RolesGuard (and the AuthService they use).
    AuthModule,
    // Hotel, Room and RoomAvailability models (exported by HotelsModule).
    HotelsModule,
    // GEN-01: confirmation and cancellation notifications.
    NotificationsModule,
    MongooseModule.forFeature([
      { name: HotelBooking.name, schema: HotelBookingSchema },
      { name: Review.name, schema: ReviewSchema },
    ]),
  ],
  controllers: [
    HotelBookingsController,
    HotelModeratorReservationsController,
    ReviewsController,
  ],
  providers: [
    HotelBookingsService,
    HotelReservationsService,
    HotelModeratorReservationsService,
    ReviewsService,
    // GEN-01: the shared in-app notifications service fills the
    // NotificationsPort that the booking services already call.
    { provide: HOTEL_NOTIFICATIONS_PORT, useExisting: NotificationsService },
    // PAY-03: HTL-21 cancellations are refunded through Stripe.
    {
      provide: HOTEL_REFUND_PORT,
      inject: [BookingRefundsService],
      useFactory: (refunds: BookingRefundsService) =>
        refunds.forBookingType(BookingType.HOTEL),
    },
  ],
  // The payments module calls confirmPaymentForStripe(); other modules
  // reuse the rest.
  exports: [
    HotelBookingsService,
    HotelReservationsService,
    HotelModeratorReservationsService,
    ReviewsService,
    MongooseModule,
  ],
})
export class HotelBookingsModule {}
