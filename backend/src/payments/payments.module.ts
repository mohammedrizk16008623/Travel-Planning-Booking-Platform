import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';

import { UsersModule } from '../users/users.module';
import { ItineraryJwtAuthGuard } from '../itineraries/auth/jwt-auth.guard';

import { Payment, PaymentSchema } from './schemas/payment.schema';
import {
  StripeWebhookEvent,
  StripeWebhookEventSchema,
} from './schemas/stripe-webhook-event.schema';

import { PaymentsService } from './payments.service';
import { PaymentsRecoveryService } from './payments-recovery.service';
import { PaymentsController } from './payments.controller';
import { StripeClient } from './stripe.config';
import { RefundsModule } from './refunds/refunds.module';
import { BookingPaymentAdapter } from './booking-payment.adapter';
import { BOOKING_PAYMENT_PROVIDER } from './interfaces/booking-payment.interface';


import { HotelBookingsModule } from '../hotel-bookings/hotel-bookings.module';
import { FlightBookingsModule } from '../flight-bookings/flight-bookings.module';

import {
  HotelBooking,
  HotelBookingSchema,
} from '../hotel-bookings/schemas/hotel-booking.schema';

import {
  Hotel,
  HotelSchema,
} from '../hotels/schemas/hotel.schema';


@Module({
  imports: [
    UsersModule,
    HotelBookingsModule,
    FlightBookingsModule,
    RefundsModule,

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

    MongooseModule.forFeature([
      {
        name: Payment.name,
        schema: PaymentSchema,
      },
      {
        name: StripeWebhookEvent.name,
        schema: StripeWebhookEventSchema,
      },


      {
        name: HotelBooking.name,
        schema: HotelBookingSchema,
      },
      {
        name: Hotel.name,
        schema: HotelSchema,
      },

    ]),
  ],

  providers: [
    PaymentsService,
    PaymentsRecoveryService,
    StripeClient,
    ItineraryJwtAuthGuard,
    {
      provide: BOOKING_PAYMENT_PROVIDER,
      useClass: BookingPaymentAdapter,
    },
  ],

  controllers: [PaymentsController],
})
export class PaymentsModule {}
