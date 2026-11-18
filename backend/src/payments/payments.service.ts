import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Model, Types } from 'mongoose';
import type Stripe from 'stripe';
import { BOOKING_PAYMENT_PROVIDER } from './interfaces/booking-payment.interface';
import type { BookingPaymentProvider } from './interfaces/booking-payment.interface';
import {
  assertPaymentEligible,
  type PayableBooking,
} from './payment-eligibility';
import {
  BookingConfirmationStatus,
  BookingType,
  Payment,
  PaymentDocument,
  PaymentStatus,
} from './schemas/payment.schema';
import { StripeClient } from './stripe.config';
import {
  StripeWebhookEvent,
  WebhookEventStatus,
} from './schemas/stripe-webhook-event.schema';

const MAX_RECOVERY_AGE_MS = 60 * 60 * 1000;
const RECOVERY_LEASE_MS = 60_000;

export type WebhookClaimResult =
  | { outcome: 'claimed'; processingToken: string }
  | { outcome: 'completed' }
  | { outcome: 'busy' };
@Injectable()
export class PaymentsService {
  constructor(
    @InjectModel(Payment.name)
    private readonly paymentModel: Model<Payment>,

    @InjectModel(StripeWebhookEvent.name)
    private readonly webhookEventModel: Model<StripeWebhookEvent>,

    @Inject(BOOKING_PAYMENT_PROVIDER)
    private readonly bookingProvider: BookingPaymentProvider,

    private readonly stripeClient: StripeClient,
  ) {}

  async findById(id: string): Promise<PaymentDocument | null> {
    return this.paymentModel.findById(id).exec();
  }

  async getPaymentForUser(paymentId: string, userId: string) {
    if (!Types.ObjectId.isValid(paymentId)) {
      throw new NotFoundException('Payment not found');
    }

    const payment = await this.findById(paymentId);

    if (!payment) {
      throw new NotFoundException('Payment not found');
    }


    const booking = await this.bookingProvider.getBookingForUser(
      payment.bookingType,
      payment.bookingId,
      userId,
    );

    if (!booking || booking.userId !== userId) {
      throw new NotFoundException('Payment not found');
    }


    return {
      paymentId: payment.id,
      bookingType: payment.bookingType,
      bookingId: payment.bookingId,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      status: payment.status,
      bookingConfirmationStatus: payment.bookingConfirmationStatus,
    };
  }

  async retryPayment(
    paymentId: string,
    userId: string,
  ): Promise<{
    paymentId: string;
    paymentIntentId: string;
    clientSecret: string;
    status: 'requires_payment_method';
  }> {
    if (!Types.ObjectId.isValid(paymentId)) {
      throw new NotFoundException('Payment not found');
    }

    const payment = await this.findById(paymentId);

    if (!payment) {
      throw new NotFoundException('Payment not found');
    }

    // Verify ownership and booking eligibility using trusted data.

    // Verify ownership and booking eligibility using trusted data.
    const booking = await this.bookingProvider.getPayableBooking(
      payment.bookingType,
      payment.bookingId,
      userId,
    );

    if (!booking) {
      throw new NotFoundException('Payment not found');
    }

    assertPaymentEligible(booking, userId);


    // Do not retry when the amount or currency has changed.
    if (
      booking.bookingId !== payment.bookingId ||
      booking.amountMinor !== payment.amountMinor ||
      booking.currency !== payment.currency
    ) {
      throw new ConflictException('Booking payment details have changed');
    }

    if (
      payment.status !== PaymentStatus.FAILED &&
      payment.status !== PaymentStatus.PROCESSING
    ) {
      throw new ConflictException('Payment is not eligible for retry');
    }

    if (!payment.stripePaymentIntentId) {
      throw new ConflictException(
        'Payment requires reconciliation before retry',
      );
    }

    // Retrieve the existing PaymentIntent. Do not create a new one.
    const intent = await this.stripeClient.client.paymentIntents.retrieve(
      payment.stripePaymentIntentId,
    );

    this.assertWebhookPaymentMatches(intent, payment);

    if (intent.status !== 'requires_payment_method') {
      throw new ConflictException(
        'Stripe PaymentIntent is not ready for retry',
      );
    }

    if (!intent.client_secret) {
      throw new ConflictException('Stripe PaymentIntent has no client secret');
    }

    return {
      paymentId: payment.id,
      paymentIntentId: intent.id,
      clientSecret: intent.client_secret,
      status: 'requires_payment_method',
    };
  }

  async validateBookingForPayment(
    bookingType: BookingType,
    bookingId: string,
    authenticatedUserId: string,
  ): Promise<void> {
    const booking = await this.bookingProvider.getPayableBooking(
      bookingType,
      bookingId,
      authenticatedUserId,
    );

    assertPaymentEligible(booking, authenticatedUserId);
  }

  async claimPaymentRecovery(paymentId: string): Promise<{
    payment: PaymentDocument;
    recoveryToken: string;
  } | null> {
    if (!Types.ObjectId.isValid(paymentId)) {
      return null;
    }

    const now = new Date();
    const recoveryToken = randomUUID();

    const payment = await this.paymentModel
      .findOneAndUpdate(
        {
          _id: new Types.ObjectId(paymentId),
          $or: [
            { status: PaymentStatus.RECONCILIATION_REQUIRED },
            {
              status: PaymentStatus.RECONCILING,
              recoveryLeaseExpiresAt: { $lte: now },
            },
          ],
        },
        {
          $set: {
            status: PaymentStatus.RECONCILING,
            recoveryToken,
            recoveryLeaseExpiresAt: new Date(now.getTime() + RECOVERY_LEASE_MS),
          },
        },
        { new: true },
      )
      .exec();

    if (!payment) {
      return null;
    }

    return { payment, recoveryToken };
  }

  async completePaymentRecovery(
    paymentId: string,
    recoveryToken: string,
    stripePaymentIntentId: string,
  ): Promise<boolean> {
    if (
      !Types.ObjectId.isValid(paymentId) ||
      !recoveryToken ||
      !stripePaymentIntentId
    ) {
      return false;
    }

    const payment = await this.paymentModel
      .findOneAndUpdate(
        {
          _id: new Types.ObjectId(paymentId),
          status: PaymentStatus.RECONCILING,
          recoveryToken,
          recoveryLeaseExpiresAt: { $gt: new Date() },
        },
        {
          $set: {
            status: PaymentStatus.PROCESSING,
            stripePaymentIntentId,
          },
          $unset: {
            recoveryToken: '',
            recoveryLeaseExpiresAt: '',
          },
        },
        { new: true },
      )
      .exec();

    return payment !== null;
  }

  private createStripeIntent(
    paymentId: string,
    bookingType: BookingType,
    bookingId: string,
    amountMinor: number,
    currency: string,
  ): Promise<Stripe.PaymentIntent> {
    return this.stripeClient.client.paymentIntents.create(
      {
        amount: amountMinor,
        currency: currency.toLowerCase(),
        automatic_payment_methods: { enabled: true },
        metadata: {
          paymentId,
          bookingType,
          bookingId,
        },
      },
      { idempotencyKey: `payment-${paymentId}` },
    );
  }

  private assertIntentMatchesBooking(
    intent: Stripe.PaymentIntent,
    paymentId: string,
    bookingType: BookingType,
    bookingId: string,
    booking: PayableBooking,
  ): void {
    if (
      intent.amount !== booking.amountMinor ||
      intent.currency.toLowerCase() !== booking.currency.toLowerCase() ||
      intent.metadata.paymentId !== paymentId ||
      intent.metadata.bookingType !== String(bookingType) ||
      intent.metadata.bookingId !== bookingId ||
      intent.status === 'canceled'
    ) {
      throw new ConflictException(
        'Stripe PaymentIntent does not match the booking',
      );
    }
  }

  private paymentResponse(paymentId: string, intent: Stripe.PaymentIntent) {
    return {
      paymentId,
      paymentIntentId: intent.id,
      clientSecret: intent.client_secret,
      status: PaymentStatus.PROCESSING,
    };
  }

  private async recoverPayment(
    existing: PaymentDocument,
    booking: PayableBooking,
    bookingType: BookingType,
    bookingId: string,
  ) {
    const ageMs = Date.now() - existing.createdAt.getTime();

    if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > MAX_RECOVERY_AGE_MS) {
      throw new ConflictException('Payment requires manual reconciliation');
    }

    if (
      existing.amountMinor !== booking.amountMinor ||
      existing.currency !== booking.currency
    ) {
      throw new ConflictException('Booking payment details have changed');
    }

    const claim = await this.claimPaymentRecovery(existing.id);

    if (!claim) {
      throw new ConflictException('Payment recovery is already in progress');
    }

    let intent: Stripe.PaymentIntent;

    if (claim.payment.stripePaymentIntentId) {
      intent = await this.stripeClient.client.paymentIntents.retrieve(
        claim.payment.stripePaymentIntentId,
      );
    } else {
      // Replay only the original operation within our recovery window.
      // If Stripe cannot establish the outcome, keep it unresolved.
      intent = await this.createStripeIntent(
        claim.payment.id,
        bookingType,
        bookingId,
        claim.payment.amountMinor,
        claim.payment.currency,
      );
    }

    this.assertIntentMatchesBooking(
      intent,
      claim.payment.id,
      bookingType,
      bookingId,
      booking,
    );

    const completed = await this.completePaymentRecovery(
      claim.payment.id,
      claim.recoveryToken,
      intent.id,
    );

    if (!completed) {
      throw new ConflictException('Payment recovery ownership expired');
    }

    return this.paymentResponse(claim.payment.id, intent);
  }

  async createPayment(
    bookingType: BookingType,
    bookingId: string,
    authenticatedUserId: string,
  ) {
    const booking = await this.bookingProvider.getPayableBooking(
      bookingType,
      bookingId,
      authenticatedUserId,
    );

    assertPaymentEligible(booking, authenticatedUserId);

    const existing = await this.paymentModel
      .findOne({
        bookingType,
        bookingId,
        status: {
          $in: [
            PaymentStatus.PENDING,
            PaymentStatus.PROCESSING,
            PaymentStatus.RECONCILIATION_REQUIRED,
            PaymentStatus.RECONCILING,
          ],
        },
      })
      .exec();

    if (existing) {
      if (
        existing.status === PaymentStatus.RECONCILIATION_REQUIRED ||
        existing.status === PaymentStatus.RECONCILING
      ) {
        return this.recoverPayment(existing, booking, bookingType, bookingId);
      }

      throw new ConflictException(
        'An active payment already exists for this booking',
      );
    }

    const payment = await this.paymentModel.create({
      bookingType,
      bookingId,
      amountMinor: booking.amountMinor,
      currency: booking.currency,
      status: PaymentStatus.PENDING,
    });

    let intent: Stripe.PaymentIntent;

    try {
      intent = await this.createStripeIntent(
        payment.id,
        bookingType,
        bookingId,
        booking.amountMinor,
        booking.currency,
      );
    } catch (error) {
      payment.status = PaymentStatus.RECONCILIATION_REQUIRED;

      try {
        await payment.save();
      } catch {
        // The original payment reservation remains in MongoDB.
        // Pending records also require a separate stale-record recovery path.
      }

      throw error;
    }

    payment.stripePaymentIntentId = intent.id;
    payment.status = PaymentStatus.PROCESSING;
    await payment.save();

    return this.paymentResponse(payment.id, intent);
  }

  private assertWebhookPaymentMatches(
    intent: Stripe.PaymentIntent,
    payment: PaymentDocument,
  ): void {
    if (
      intent.id !== payment.stripePaymentIntentId ||
      intent.amount !== payment.amountMinor ||
      intent.currency.toUpperCase() !== payment.currency ||
      intent.metadata.paymentId !== payment.id ||
      intent.metadata.bookingType !== String(payment.bookingType) ||
      intent.metadata.bookingId !== payment.bookingId
    ) {
      throw new ConflictException(
        'Stripe webhook payment details do not match',
      );
    }
  }

  async claimPaymentWebhook(paymentId: Types.ObjectId): Promise<string | null> {
    const now = new Date();
    const token = randomUUID();
    const leaseExpiresAt = new Date(now.getTime() + 60_000);

    const payment = await this.paymentModel
      .findOneAndUpdate(
        {
          _id: paymentId,
          $or: [
            { webhookProcessingToken: { $exists: false } },
            { webhookProcessingToken: null },
            { webhookProcessingLeaseExpiresAt: { $lte: now } },
          ],
        },
        {
          $set: {
            webhookProcessingToken: token,
            webhookProcessingLeaseExpiresAt: leaseExpiresAt,
          },
        },
        { new: true },
      )
      .exec();

    return payment?.webhookProcessingToken === token ? token : null;
  }

  async releasePaymentWebhook(
    paymentId: Types.ObjectId,
    token: string,
  ): Promise<boolean> {
    const result = await this.paymentModel.updateOne(
      {
        _id: paymentId,
        webhookProcessingToken: token,
      },
      {
        $unset: {
          webhookProcessingToken: '',
          webhookProcessingLeaseExpiresAt: '',
        },
      },
    );

    return result.modifiedCount === 1;
  }

  async claimWebhookEvent(
    eventId: string,
    eventType: string,
    paymentIntentId?: string,
  ): Promise<WebhookClaimResult> {
    const now = new Date();
    const processingToken = randomUUID();
    const leaseExpiresAt = new Date(now.getTime() + 60_000);

    try {
      const event = await this.webhookEventModel
        .findOneAndUpdate(
          {
            stripeEventId: eventId,
            $or: [
              { status: WebhookEventStatus.FAILED },
              {
                status: WebhookEventStatus.PROCESSING,
                processingLeaseExpiresAt: { $lte: now },
              },
            ],
          },
          {
            $set: {
              eventType,
              paymentIntentId,
              status: WebhookEventStatus.PROCESSING,
              processingToken,
              processingLeaseExpiresAt: leaseExpiresAt,
            },
            $setOnInsert: {
              stripeEventId: eventId,
            },
          },
          { upsert: true, new: true },
        )
        .exec();

      if (event?.processingToken === processingToken) {
        return { outcome: 'claimed', processingToken };
      }
    } catch (error: unknown) {
      const isDuplicateKey =
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 11000;

      if (!isDuplicateKey) {
        throw error;
      }
    }

    const existing = await this.webhookEventModel
      .findOne({ stripeEventId: eventId })
      .exec();

    if (existing?.status === WebhookEventStatus.COMPLETED) {
      return { outcome: 'completed' };
    }

    return { outcome: 'busy' };
  }

  async completeWebhookEvent(
    eventId: string,
    processingToken: string,
  ): Promise<boolean> {
    const result = await this.webhookEventModel.updateOne(
      {
        stripeEventId: eventId,
        status: WebhookEventStatus.PROCESSING,
        processingToken,
      },
      {
        $set: {
          status: WebhookEventStatus.COMPLETED,
        },
        $unset: {
          processingToken: '',
          processingLeaseExpiresAt: '',
          errorMessage: '',
        },
      },
    );

    return result.modifiedCount === 1;
  }

  async failWebhookEvent(
    eventId: string,
    processingToken: string,
    error: unknown,
  ): Promise<boolean> {
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown processing error';

    const result = await this.webhookEventModel.updateOne(
      {
        stripeEventId: eventId,
        status: WebhookEventStatus.PROCESSING,
        processingToken,
      },
      {
        $set: {
          status: WebhookEventStatus.FAILED,
          errorMessage,
        },
        $unset: {
          processingToken: '',
          processingLeaseExpiresAt: '',
        },
      },
    );

    return result.modifiedCount === 1;
  }

  async processStripeWebhook(
    event: Stripe.Event,
  ): Promise<{ received: true; processed: boolean }> {
    const supportedEvents = [
      'payment_intent.succeeded',
      'payment_intent.payment_failed',
      'payment_intent.canceled',
    ];

    if (!supportedEvents.includes(event.type)) {
      return { received: true, processed: false };
    }

    const intent = event.data.object as Stripe.PaymentIntent;

    let payment = await this.paymentModel
      .findOne({ stripePaymentIntentId: intent.id })
      .exec();

    if (!payment) {
      throw new ConflictException(
        'No payment record matches the Stripe PaymentIntent',
      );
    }

    this.assertWebhookPaymentMatches(intent, payment);

    const expectedStatuses: Record<string, string> = {
      'payment_intent.succeeded': 'succeeded',
      'payment_intent.payment_failed': 'requires_payment_method',
      'payment_intent.canceled': 'canceled',
    };

    if (intent.status !== expectedStatuses[event.type]) {
      throw new ConflictException(
        'Stripe webhook event type does not match PaymentIntent status',
      );
    }

    const claim = await this.claimWebhookEvent(event.id, event.type, intent.id);

    if (claim.outcome === 'completed') {
      return { received: true, processed: false };
    }

    if (claim.outcome === 'busy') {
      throw new ServiceUnavailableException(
        'Webhook event is currently being processed',
      );
    }

    const token = claim.processingToken;
    let paymentToken: string | null = null;

    const isNonSuccessEvent =
      event.type === 'payment_intent.payment_failed' ||
      event.type === 'payment_intent.canceled';

    try {
      paymentToken = await this.claimPaymentWebhook(payment._id);

      if (paymentToken === null) {
        throw new ServiceUnavailableException(
          'Payment is currently being processed by another webhook',
        );
      }

      // Re-read payment after acquiring exclusive processing ownership.
      const lockedPayment = await this.paymentModel
        .findById(payment._id)
        .exec();

      if (!lockedPayment) {
        throw new ConflictException(
          'Payment disappeared during webhook processing',
        );
      }

      this.assertWebhookPaymentMatches(intent, lockedPayment);
      payment = lockedPayment;
      if (isNonSuccessEvent) {
        const currentIntent =
          await this.stripeClient.client.paymentIntents.retrieve(intent.id);

        if (
          currentIntent.status === 'succeeded' ||
          currentIntent.status === 'processing' ||
          currentIntent.status === 'requires_confirmation' ||
          currentIntent.status === 'requires_action'
        ) {
          // This event no longer represents the current
          // PaymentIntent state. Do not regress our payment.
          const completed = await this.completeWebhookEvent(event.id, token);

          if (!completed) {
            throw new ServiceUnavailableException(
              'Webhook event completion lost ownership',
            );
          }

          return { received: true, processed: false };
        }

        if (
          (event.type === 'payment_intent.payment_failed' &&
            currentIntent.status !== 'requires_payment_method') ||
          (event.type === 'payment_intent.canceled' &&
            currentIntent.status !== 'canceled')
        ) {
          throw new ConflictException(
            'Stripe PaymentIntent status requires reconciliation',
          );
        }
      }

      if (event.type === 'payment_intent.succeeded') {
        // Record Stripe success first, independently of booking confirmation.
        await this.paymentModel.updateOne(
          {
            _id: payment._id,
            status: {
              $in: [PaymentStatus.PROCESSING, PaymentStatus.FAILED],
            },
          },
          {
            $set: {
              status: PaymentStatus.SUCCEEDED,
              bookingConfirmationStatus: BookingConfirmationStatus.PENDING,
            },
          },
        );

        // Re-read the payment to avoid relying on the original,
        // potentially stale document.
        const currentPayment = await this.paymentModel
          .findById(payment._id)
          .exec();

        if (
          !currentPayment ||
          currentPayment.status !== PaymentStatus.SUCCEEDED
        ) {
          throw new ConflictException(
            'Payment success requires reconciliation',
          );
        }

        if (
          currentPayment.bookingConfirmationStatus !==
          BookingConfirmationStatus.CONFIRMED
        ) {
          // The real booking provider must implement idempotency
          // using the Stripe PaymentIntent ID.
          await this.bookingProvider.confirmPaidBooking(
            currentPayment.bookingType,
            currentPayment.bookingId,
            intent.id,
          );

          const confirmationResult = await this.paymentModel.updateOne(
            {
              _id: currentPayment._id,
              status: PaymentStatus.SUCCEEDED,
              bookingConfirmationStatus: {
                $ne: BookingConfirmationStatus.CONFIRMED,
              },
            },
            {
              $set: {
                bookingConfirmationStatus: BookingConfirmationStatus.CONFIRMED,
              },
            },
          );

          if (confirmationResult.matchedCount === 0) {
            const latest = await this.paymentModel
              .findById(currentPayment._id)
              .exec();

            if (
              latest?.status !== PaymentStatus.SUCCEEDED ||
              latest.bookingConfirmationStatus !==
                BookingConfirmationStatus.CONFIRMED
            ) {
              throw new ConflictException(
                'Booking confirmation state requires reconciliation',
              );
            }
          }
        }
      } else if (event.type === 'payment_intent.payment_failed') {
        // Never regress a payment already known to have succeeded.
        await this.paymentModel.updateOne(
          {
            _id: payment._id,
            status: {
              $nin: [PaymentStatus.SUCCEEDED, PaymentStatus.CANCELED],
            },
          },
          {
            $set: { status: PaymentStatus.FAILED },
          },
        );
      } else if (event.type === 'payment_intent.canceled') {
        await this.paymentModel.updateOne(
          {
            _id: payment._id,
            status: { $ne: PaymentStatus.SUCCEEDED },
          },
          {
            $set: { status: PaymentStatus.CANCELED },
          },
        );
      }

      const completed = await this.completeWebhookEvent(event.id, token);

      if (!completed) {
        throw new ServiceUnavailableException(
          'Webhook event completion lost ownership',
        );
      }

      return { received: true, processed: true };
    } catch (error: unknown) {
      await this.failWebhookEvent(event.id, token, error);
      throw error;
    } finally {
      if (paymentToken !== null) {
        await this.releasePaymentWebhook(payment._id, paymentToken);
      }
    }
  }
}
