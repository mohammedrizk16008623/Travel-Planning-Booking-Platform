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
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type Stripe from 'stripe';

import { ItineraryJwtAuthGuard } from '../itineraries/auth/jwt-auth.guard';
import { CurrentUser } from '../itineraries/auth/current-user.decorator';
import type { AuthenticatedUser } from '../itineraries/auth/authenticated-user';

import { CreatePaymentDto } from './dto/create-payment.dto';
import { PaymentsService } from './payments.service';
import { StripeClient } from './stripe.config';

@ApiTags('Payments')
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
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Pay for my booking with Stripe (PAY-01)',
    description:
      'The booking must be Pending Payment with an active hold and its policies accepted (PAY-02). Returns a Stripe PaymentIntent client secret; the Stripe webhook confirms the booking once it is paid.',
  })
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
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Retry a failed payment (PAY-01)' })
  retryPayment(
    @Param('id') paymentId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.paymentsService.retryPayment(paymentId, user.userId);
  }

  // Get only the payment details authorized for this user.
  @Get(':id')
  @UseGuards(ItineraryJwtAuthGuard)
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'View one of my payments (PAY-01)' })
  getPayment(
    @Param('id') paymentId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.paymentsService.getPaymentForUser(paymentId, user.userId);
  }

  // Stripe webhooks use signature verification, not user JWTs.
  @Post('webhook')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Stripe webhook (PAY-01): called by Stripe, not by users',
    description:
      'Needs the stripe-signature header made with STRIPE_WEBHOOK_SECRET. Locally, run `stripe listen --forward-to localhost:3000/api/payments/webhook`.',
  })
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
