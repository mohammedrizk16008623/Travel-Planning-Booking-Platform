import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import {
  HotelRolesGuard,
  HotelsAuthGuard,
} from '../hotels/auth/hotels-auth.guard';
import { HotelsModule } from '../hotels/hotels.module';
import { UsersModule } from '../users/users.module';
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
    // User model + JWT verification, needed by HotelsAuthGuard.
    UsersModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const secret = configService.get<string>('JWT_SECRET');
        if (!secret) {
          throw new Error('JWT_SECRET is not configured');
        }
        return { secret };
      },
    }),
    // Hotel, Room and RoomAvailability models (exported by HotelsModule).
    HotelsModule,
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
    HotelsAuthGuard,
    HotelRolesGuard,
  ],
  // The payments module calls confirmPayment(); later controllers reuse these.
  exports: [
    HotelBookingsService,
    HotelReservationsService,
    HotelModeratorReservationsService,
    ReviewsService,
    MongooseModule,
  ],
})
export class HotelBookingsModule {}