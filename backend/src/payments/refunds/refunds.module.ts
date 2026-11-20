
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import Stripe from 'stripe';

import { AuthModule } from '../../auth/auth.module';
import { NotificationsModule } from '../../notifications/notifications.module';

import {
  HotelBooking,
  HotelBookingSchema,
} from '../../hotel-bookings/schemas/hotel-booking.schema';

import {
  FlightBooking,
  FlightBookingSchema,
} from '../../flight-bookings/schemas/flight-booking.schema';

import {
  Payment,
  PaymentSchema,
} from '../schemas/payment.schema';

import {
  BookingRefund,
  BookingRefundSchema,
} from './booking-refund.schema';

import {
  BookingRefundsService,
  REFUNDS_STRIPE,
  StripeProvider,
} from './booking-refunds.service';

import { RefundDetailsService } from './refund-details.service';
import { RefundsController } from './refunds.controller';
import { RefundReconciliationService } from './refund-reconciliation.service';
import { RefundRecoveryService } from './refund-recovery.service';
import { RefundNotificationsService } from './refund-notifications.service';
import { RefundAuthorizationService } from './refund-authorization.service';

@Module({
  imports: [
    AuthModule,
    NotificationsModule,

    MongooseModule.forFeature([
      { name: Payment.name, schema: PaymentSchema },
      { name: BookingRefund.name, schema: BookingRefundSchema },
      { name: HotelBooking.name, schema: HotelBookingSchema },
      { name: FlightBooking.name, schema: FlightBookingSchema },
    ]),
  ],

  controllers: [RefundsController],

  providers: [
    BookingRefundsService,
    RefundAuthorizationService,
    RefundDetailsService,
    RefundReconciliationService,
    RefundRecoveryService,
    RefundNotificationsService,

    {
      provide: REFUNDS_STRIPE,
      inject: [ConfigService],
      useFactory: (config: ConfigService): StripeProvider => {
        let client: Stripe | undefined;

        return () => {
          if (!client) {
            const key =
              config.get<string>('STRIPE_SECRET_KEY');

            if (!key) {
              throw new Error(
                'STRIPE_SECRET_KEY is not configured',
              );
            }

            client = new Stripe(key);
          }

          return client;
        };
      },
    },
  ],

  exports: [
    BookingRefundsService,
    RefundDetailsService,
    RefundReconciliationService,
    RefundNotificationsService,
  ],
})
export class RefundsModule {}
