import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { ConfigService } from '@nestjs/config';
import type Stripe from 'stripe';

import { ItineraryJwtAuthGuard } from '../itineraries/auth/jwt-auth.guard';
import { CurrentUser } from '../itineraries/auth/current-user.decorator';
import type { AuthenticatedUser } from '../itineraries/auth/authenticated-user';

import { CreatePaymentDto } from './dto/create-payment.dto';
import { PaymentsService } from './payments.service';
import { StripeClient } from './stripe.config';

@Controller('api/payments')
export class PaymentsController {
  constructor(
    private readonly stripeClient: StripeClient,
    private readonly configService: ConfigService,
    private readonly paymentsService: PaymentsService,
  ) {}

  // Create a payment for an eligible booking.
  @Post()
  @UseGuards(ItineraryJwtAuthGuard)
  createPayment(
    @Body() dto: CreatePaymentDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.paymentsService.createPayment(
      dto.bookingType,
      dto.bookingId,
      user.userId,
    );
  }

  // Retry an existing payment using its Stripe PaymentIntent.
  @Post(':id/retry')
  @UseGuards(ItineraryJwtAuthGuard)
  @HttpCode(200)
  retryPayment(
    @Param('id') paymentId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.paymentsService.retryPayment(paymentId, user.userId);
  }

  // Get only the payment details authorized for this user.
  @Get(':id')
  @UseGuards(ItineraryJwtAuthGuard)
  getPayment(
    @Param('id') paymentId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.paymentsService.getPaymentForUser(paymentId, user.userId);
  }

  // Stripe webhooks use signature verification, not user JWTs.
  @Post('webhook')
  @HttpCode(200)
  async handleWebhook(
    @Req() request: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature?: string,
  ): Promise<{ received: true; processed: boolean }> {
    const secret = this.configService.get<string>('STRIPE_WEBHOOK_SECRET');

    if (!secret || !signature || !request.rawBody) {
      throw new BadRequestException('Missing Stripe webhook verification data');
    }

    let event: Stripe.Event;

    try {
      event = this.stripeClient.client.webhooks.constructEvent(
        request.rawBody,
        signature,
        secret,
      );
    } catch {
      throw new BadRequestException('Invalid Stripe webhook signature');
    }
    if (event.livemode) {
      throw new BadRequestException(
        'Only Stripe test-mode events are accepted',
      );
    }

    return this.paymentsService.processStripeWebhook(event);
  }
}
