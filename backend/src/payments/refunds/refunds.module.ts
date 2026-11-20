import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import Stripe from 'stripe';
import { Payment, PaymentSchema } from '../schemas/payment.schema';
import { BookingRefund, BookingRefundSchema } from './booking-refund.schema';
import {
  BookingRefundsService,
  REFUNDS_STRIPE,
  StripeProvider,
} from './booking-refunds.service';

/**
 * PAY-03 refunds, in their own module so the hotel and flight booking
 * modules can use them: PaymentsModule imports those modules, so they
 * cannot import PaymentsModule back.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Payment.name, schema: PaymentSchema },
      { name: BookingRefund.name, schema: BookingRefundSchema },
    ]),
  ],
  providers: [
    BookingRefundsService,
    {
      // Created on first use, so modules that never refund do not need the
      // Stripe key (the payments module itself still requires it).
      provide: REFUNDS_STRIPE,
      inject: [ConfigService],
      useFactory: (config: ConfigService): StripeProvider => {
        let client: Stripe | undefined;
        return () => {
          if (!client) {
            const key = config.get<string>('STRIPE_SECRET_KEY');
            if (!key) throw new Error('STRIPE_SECRET_KEY is not configured');
            client = new Stripe(key);
          }
          return client;
        };
      },
    },
  ],
  exports: [BookingRefundsService],
})
export class RefundsModule {}
