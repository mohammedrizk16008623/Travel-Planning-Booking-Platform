import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';

@Injectable()
export class StripeClient {
  readonly client: Stripe;

  constructor(configService: ConfigService) {
    const secretKey = configService.get<string>('STRIPE_SECRET_KEY');

    if (!secretKey) {
      throw new Error('STRIPE_SECRET_KEY is not configured');
    }
    if (!/^(sk|rk)_test_/.test(secretKey)) {
      throw new Error('STRIPE_SECRET_KEY must be a Stripe test-mode key');
    }

    this.client = new Stripe(secretKey);
  }
}
