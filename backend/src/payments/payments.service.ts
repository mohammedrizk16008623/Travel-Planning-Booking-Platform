import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Model, Types } from 'mongoose';
import type Stripe from 'stripe';
import { PLATFORM_CURRENCY } from '../itineraries/common/platform-currency';
import { BOOKING_PAYMENT_PROVIDER } from './interfaces/booking-payment.interface';
import type { BookingPaymentProvider } from './interfaces/booking-payment.interface';
import {
  assertPaymentEligible,
  type PayableBooking,
} from './payment-eligibility';
import {
  BookingConfirmationStatus,
  BookingType,
  bookingTypeOfPayment,
  Payment,
  PaymentDocument,
  PaymentStatus,
  PaymentRefundStatus,
} from './schemas/payment.schema';
import { StripeClient } from './stripe.config';
import { RefundReconciliationService } from './refunds/refund-reconciliation.service';
import { RefundNotificationsService } from './refunds/refund-notifications.service';
import {
  StripeWebhookEvent,
  WebhookEventStatus,
} from './schemas/stripe-webhook-event.schema';
import {
  classifyPaymentIntentForExpiration,
  isBookingSafelyExpired,
} from './payment-expiration';

const MAX_RECOVERY_AGE_MS = 60 * 60 * 1000;
const RECOVERY_LEASE_MS = 60_000;

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}

export type WebhookClaimResult =
  | { outcome: 'claimed'; processingToken: string }
  | { outcome: 'completed' }
  | { outcome: 'busy' };
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectModel(Payment.name)
    private readonly paymentModel: Model<Payment>,

    @InjectModel(StripeWebhookEvent.name)
    private readonly webhookEventModel: Model<StripeWebhookEvent>,

    @Inject(BOOKING_PAYMENT_PROVIDER)
    private readonly bookingProvider: BookingPaymentProvider,

    private readonly stripeClient: StripeClient,
    @Optional()
    private readonly refundReconciliation?: RefundReconciliationService,
    @Optional()
    private readonly refundNotifications?: RefundNotificationsService,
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
      refundStatus: payment.refundStatus ?? PaymentRefundStatus.NOT_REQUIRED,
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
      booking.currency !== payment.currency ||
      (payment.bookingType === BookingType.FLIGHT_CHANGE &&
        !this.isForHold(payment, booking))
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
    assertPaymentEligible(booking, userId);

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
    assertPaymentEligible(booking, booking.userId);

    return this.paymentResponse(claim.payment.id, intent);
  }

  /** The payment that stops a second one from being opened, if any. */
  private findOpenPayment(
    bookingType: BookingType,
    bookingId: string,
  ): Promise<PaymentDocument | null> {
    const open = [
      PaymentStatus.PENDING,
      PaymentStatus.PROCESSING,
      PaymentStatus.RECONCILIATION_REQUIRED,
      PaymentStatus.RECONCILING,
      PaymentStatus.FAILED,
    ];
    if (bookingType === BookingType.FLIGHT_CHANGE) {
      // FLT-27: a booking can be changed again after a paid change, so a
      // payment that is settled (applied or refunded) does not count.
      return this.paymentModel
        .findOne({
          bookingType,
          bookingId,
          $or: [
            { status: { $in: open } },
            {
              status: PaymentStatus.SUCCEEDED,
              bookingConfirmationStatus: {
                $ne: BookingConfirmationStatus.CONFIRMED,
              },
              refundStatus: PaymentRefundStatus.NOT_REQUIRED,
            },
          ],
        })
        .exec();
    }
    return this.paymentModel
      .findOne({
        bookingType,
        bookingId,
        status: { $in: [...open, PaymentStatus.SUCCEEDED] },
      })
      .exec();
  }

  /** FLT-27: whether a payment was opened for this hold and not an older one. */
  private isForHold(payment: PaymentDocument, booking: PayableBooking) {
    return payment.holdExpiresAt?.getTime() === booking.holdExpiresAt.getTime();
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
      true,
    );

    assertPaymentEligible(booking, authenticatedUserId);

    let existing = await this.findOpenPayment(bookingType, bookingId);

    // FLT-27: the traveller chose another flight since that payment was
    // opened. Close it at Stripe first, so only one of the two can be paid.
    if (
      existing &&
      bookingType === BookingType.FLIGHT_CHANGE &&
      existing.status !== PaymentStatus.SUCCEEDED &&
      !this.isForHold(existing, booking)
    ) {
      const closed = await this.cancelPaymentForExpiredBooking(existing.id);
      if (closed !== 'canceled' && closed !== 'already_canceled') {
        throw new ConflictException(
          'The payment for your previous flight change is still being processed. Please try again shortly.',
        );
      }
      existing = await this.findOpenPayment(bookingType, bookingId);
    }

    if (existing) {
      // Failed, or opened and left (another tab, a lost address): the traveller
      // continues the same PaymentIntent instead of waiting out the hold.
      if (
        existing.status === PaymentStatus.FAILED ||
        (existing.status === PaymentStatus.PROCESSING &&
          existing.stripePaymentIntentId)
      ) {
        return this.retryPayment(existing.id, authenticatedUserId);
      }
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

    if (booking.currency !== PLATFORM_CURRENCY) {
      throw new ConflictException(
        `New booking payments must use ${PLATFORM_CURRENCY}`,
      );
    }

    let payment: PaymentDocument;
    try {
      payment = await this.paymentModel.create({
        bookingType,
        bookingId,
        amountMinor: booking.amountMinor,
        currency: booking.currency,
        holdExpiresAt: booking.holdExpiresAt,
        status: PaymentStatus.PENDING,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException(
          'An active payment already exists for this booking',
        );
      }
      throw error;
    }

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
    assertPaymentEligible(booking, authenticatedUserId);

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

  async cancelPaymentForExpiredBooking(
    paymentId: string,
  ): Promise<
    'canceled' | 'already_canceled' | 'not_expired' | 'reconciliation_required'
  > {
    if (!Types.ObjectId.isValid(paymentId)) {
      throw new NotFoundException('Payment not found');
    }

    const payment = await this.findById(paymentId);

    if (!payment) {
      throw new NotFoundException('Payment not found');
    }

    if (
      payment.status === PaymentStatus.SUCCEEDED ||
      payment.bookingConfirmationStatus === BookingConfirmationStatus.CONFIRMED
    ) {
      return 'reconciliation_required';
    }

    // Serialize cancellation with payment webhook processing.
    const token = await this.claimPaymentWebhook(payment._id);

    if (!token) {
      throw new ServiceUnavailableException(
        'Payment is currently being processed',
      );
    }

    try {
      // Reload the payment after acquiring the lock.
      const current = await this.paymentModel.findById(payment._id).exec();

      if (!current) {
        throw new NotFoundException('Payment not found');
      }

      if (
        current.status === PaymentStatus.SUCCEEDED ||
        current.bookingConfirmationStatus ===
          BookingConfirmationStatus.CONFIRMED
      ) {
        return 'reconciliation_required';
      }

      // Authoritative booking state is required.
      const booking = await this.bookingProvider.getBookingExpirationState(
        current.bookingType,
        current.bookingId,
        ...(current.bookingType === BookingType.FLIGHT_CHANGE
          ? [current.holdExpiresAt]
          : []),
      );

      if (!isBookingSafelyExpired(booking, current.bookingId)) {
        return 'not_expired';
      }

      if (!current.stripePaymentIntentId) {
        // There may be an unresolved Stripe creation request.
        return 'reconciliation_required';
      }

      const stripe = this.stripeClient.client;

      const intent = await stripe.paymentIntents.retrieve(
        current.stripePaymentIntentId,
      );

      this.assertWebhookPaymentMatches(intent, current);

      const decision = classifyPaymentIntentForExpiration(intent.status);

      if (
        decision === 'payment_succeeded' ||
        decision === 'reconciliation_required'
      ) {
        // Do not mark a paid or uncertain intent as canceled.
        return 'reconciliation_required';
      }

      let canceledIntent: Stripe.PaymentIntent = intent;

      if (decision === 'attempt_cancellation') {
        try {
          canceledIntent = await stripe.paymentIntents.cancel(intent.id);
        } catch (cancellationError) {
          // The cancellation may have succeeded at Stripe
          // even though its response never reached us.
          let latestIntent: Stripe.PaymentIntent;

          try {
            latestIntent = await stripe.paymentIntents.retrieve(intent.id);
          } catch {
            // Stripe's state is still unknown.
            // Preserve the original failure for retry/reconciliation.
            throw cancellationError;
          }

          this.assertWebhookPaymentMatches(latestIntent, current);

          if (
            latestIntent.status === 'succeeded' ||
            latestIntent.status === 'processing'
          ) {
            return 'reconciliation_required';
          }

          if (latestIntent.status !== 'canceled') {
            // The cancellation was not confirmed.
            throw cancellationError;
          }

          canceledIntent = latestIntent;
        }

        this.assertWebhookPaymentMatches(canceledIntent, current);

        if (canceledIntent.status !== 'canceled') {
          return 'reconciliation_required';
        }
      }

      // Persist only while this worker still owns the lock.
      const result = await this.paymentModel.updateOne(
        {
          _id: current._id,
          webhookProcessingToken: token,
          webhookProcessingLeaseExpiresAt: {
            $gt: new Date(),
          },
          status: {
            $nin: [PaymentStatus.SUCCEEDED],
          },
          bookingConfirmationStatus: {
            $ne: BookingConfirmationStatus.CONFIRMED,
          },
        },
        {
          $set: {
            status: PaymentStatus.CANCELED,
          },
        },
      );

      if (result.modifiedCount !== 1) {
        // Stripe may already be canceled while local state
        // still requires recovery.
        throw new ServiceUnavailableException(
          'Cancellation requires payment reconciliation',
        );
      }

      return decision === 'already_canceled' ? 'already_canceled' : 'canceled';
    } finally {
      await this.releasePaymentWebhook(payment._id, token);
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
      if (!isDuplicateKeyError(error)) {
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

  /**
   * Resume a refund for a payment whose booking was atomically found expired.
   * Can also be invoked by a future recovery worker; never exposed to customers.
   */
  async recoverExpiredBookingRefund(
    paymentId: string,
  ): Promise<PaymentRefundStatus> {
    if (!Types.ObjectId.isValid(paymentId)) {
      throw new NotFoundException('Payment not found');
    }
    const payment = await this.findById(paymentId);
    if (!payment) {
      throw new NotFoundException('Payment not found');
    }
    const token = await this.claimPaymentWebhook(payment._id);
    if (!token) {
      throw new ServiceUnavailableException(
        'Payment is currently being processed',
      );
    }
    try {
      const locked = await this.paymentModel.findById(payment._id).exec();
      if (!locked) {
        throw new NotFoundException('Payment not found');
      }
      if (
        locked.refundStatus === PaymentRefundStatus.NOT_REQUIRED ||
        !locked.refundStatus
      ) {
        // A recovery invocation must not manufacture a refund authorization.
        throw new ConflictException('Refund has not been authorized');
      }
      return await this.processExpiredRefundWhileLocked(locked, token);
    } finally {
      await this.releasePaymentWebhook(payment._id, token);
    }
  }

  private async processExpiredRefundWhileLocked(
    payment: PaymentDocument,
    token: string,
  ): Promise<PaymentRefundStatus> {
    if (
      payment.status !== PaymentStatus.SUCCEEDED ||
      payment.bookingConfirmationStatus ===
        BookingConfirmationStatus.CONFIRMED ||
      !payment.stripePaymentIntentId
    ) {
      throw new ConflictException(
        'Payment is not eligible for expired-booking refund',
      );
    }
    if (payment.refundStatus === PaymentRefundStatus.SUCCEEDED) {
      return PaymentRefundStatus.SUCCEEDED;
    }
    if (payment.refundStatus === PaymentRefundStatus.FAILED) {
      throw new ServiceUnavailableException(
        'Failed refund requires manual reconciliation',
      );
    }

    const filter = {
      _id: payment._id,
      status: PaymentStatus.SUCCEEDED,
      bookingConfirmationStatus: { $ne: BookingConfirmationStatus.CONFIRMED },
      webhookProcessingToken: token,
      webhookProcessingLeaseExpiresAt: { $gt: new Date() },
    };
    const stripe = this.stripeClient.client;
    // An existing refund is always preferred over a new one, even after the
    // Stripe idempotency retention window or a process restart.
    let refund: Stripe.Refund | undefined;
    let foundUnrelatedRefund = false;
    if (payment.stripeRefundId) {
      refund = await stripe.refunds.retrieve(payment.stripeRefundId);
    } else {
      let startingAfter: string | undefined;
      for (;;) {
        const page = await stripe.refunds.list({
          payment_intent: payment.stripePaymentIntentId,
          limit: 100,
          ...(startingAfter ? { starting_after: startingAfter } : {}),
        });
        const matching = page.data.filter(
          (item) =>
            item.metadata?.paymentId === payment.id &&
            item.metadata?.purpose === 'expired_booking',
        );
        if (matching.length > 1) {
          throw new ConflictException(
            'Multiple matching Stripe refunds need reconciliation',
          );
        }
        if (matching.length === 1) {
          if (refund) {
            throw new ConflictException(
              'Multiple matching Stripe refunds need reconciliation',
            );
          }
          refund = matching[0];
        }
        // Other refunds may have consumed some or all refundable funds.
        // Refuse to initiate a new full refund if ownership is ambiguous.
        if (page.data.some((item) => !matching.includes(item))) {
          foundUnrelatedRefund = true;
        }
        if (!page.has_more) break;
        if (!page.data.length) {
          throw new ConflictException(
            'Stripe refund pagination is inconsistent',
          );
        }
        startingAfter = page.data[page.data.length - 1].id;
      }
    }

    if (foundUnrelatedRefund) {
      throw new ConflictException(
        'Unrecognized Stripe refunds require reconciliation',
      );
    }

    if (!refund && payment.refundStatus === PaymentRefundStatus.REQUESTING) {
      // A past request may have reached Stripe; never issue another POST
      // after an unknown outcome merely because a list is temporarily empty.
      throw new ServiceUnavailableException(
        'Uncertain refund requires reconciliation',
      );
    }
    if (!refund) {
      const claimed = await this.paymentModel.updateOne(
        {
          ...filter,
          refundStatus: {
            $in: [PaymentRefundStatus.REQUIRED],
          },
        },
        {
          $set: {
            refundStatus: PaymentRefundStatus.REQUESTING,
            refundRequestedAt: payment.refundRequestedAt ?? new Date(),
          },
        },
      );
      if (claimed.matchedCount !== 1) {
        throw new ServiceUnavailableException(
          'Refund processing ownership was lost',
        );
      }
      refund = await stripe.refunds.create(
        {
          payment_intent: payment.stripePaymentIntentId,
          amount: payment.amountMinor,
          metadata: { paymentId: payment.id, purpose: 'expired_booking' },
        },
        { idempotencyKey: `expired-booking-refund-${payment.id}` },
      );
    }

    const intentRef =
      typeof refund.payment_intent === 'string'
        ? refund.payment_intent
        : refund.payment_intent?.id;
    if (
      intentRef !== payment.stripePaymentIntentId ||
      refund.amount !== payment.amountMinor ||
      refund.currency.toUpperCase() !== payment.currency ||
      refund.metadata?.paymentId !== payment.id ||
      refund.metadata?.purpose !== 'expired_booking'
    ) {
      throw new ConflictException('Stripe refund does not match payment');
    }

    const status =
      refund.status === 'succeeded'
        ? PaymentRefundStatus.SUCCEEDED
        : refund.status === 'pending'
          ? PaymentRefundStatus.PENDING
          : refund.status === 'failed' || refund.status === 'canceled'
            ? PaymentRefundStatus.FAILED
            : PaymentRefundStatus.RECONCILIATION_REQUIRED;

    const saved = await this.paymentModel.updateOne(filter, {
      $set: { refundStatus: status, stripeRefundId: refund.id },
    });
    if (saved.matchedCount !== 1) {
      throw new ServiceUnavailableException(
        'Refund persistence requires reconciliation',
      );
    }
    if (
      status === PaymentRefundStatus.SUCCEEDED ||
      status === PaymentRefundStatus.FAILED
    ) {
      try {
        await this.refundNotifications?.publish({
          bookingType: bookingTypeOfPayment(payment.bookingType),
          bookingId: payment.bookingId,
          amountMinor: payment.amountMinor,
          currency: payment.currency,
          status:
            status === PaymentRefundStatus.SUCCEEDED ? 'Refunded' : 'Failed',
          dedupeKey: payment.id,
        });
      } catch {
        this.logger.warn(
          `Could not publish refund outcome for payment ${payment.id}`,
        );
      }
    }
    return status;
  }

  async processStripeWebhook(
    event: Stripe.Event,
  ): Promise<{ received: true; processed: boolean }> {
    if (
      event.type === 'refund.created' ||
      event.type === 'refund.updated' ||
      event.type === 'refund.failed'
    ) {
      return {
        received: true,
        processed:
          (await this.refundReconciliation?.applyStripeEvent(
            event.data.object,
          )) ?? false,
      };
    }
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
    if (
      intent.status === 'succeeded' &&
      intent.amount_received !== payment.amountMinor
    ) {
      throw new ConflictException(
        'Stripe received a different amount than the booking total',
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

          const confirmationOutcome =
            await this.bookingProvider.confirmPaidBookingAtomically(
              currentPayment.bookingType,
              currentPayment.bookingId,
              intent.id,
              {
                amountMinor: currentPayment.amountMinor,
                currency: currentPayment.currency,
                // FLT-27: which of the booking's changes was paid for.
                ...(currentPayment.bookingType === BookingType.FLIGHT_CHANGE
                  ? { holdExpiresAt: currentPayment.holdExpiresAt }
                  : {}),
              },
            );

          if (confirmationOutcome === 'expired') {
            // Persist authorization before any external refund operation.
            const required = await this.paymentModel.updateOne(
              {
                _id: currentPayment._id,
                status: PaymentStatus.SUCCEEDED,
                bookingConfirmationStatus: {
                  $ne: BookingConfirmationStatus.CONFIRMED,
                },
                $or: [
                  { refundStatus: PaymentRefundStatus.NOT_REQUIRED },
                  { refundStatus: { $exists: false } },
                ],
              },
              { $set: { refundStatus: PaymentRefundStatus.REQUIRED } },
            );
            if (required.matchedCount !== 1) {
              const latest = await this.paymentModel
                .findById(currentPayment._id)
                .exec();
              if (
                !latest ||
                !latest.refundStatus ||
                latest.refundStatus === PaymentRefundStatus.NOT_REQUIRED
              ) {
                throw new ServiceUnavailableException(
                  'Refund authorization persistence failed',
                );
              }
              currentPayment.refundStatus = latest.refundStatus;
              currentPayment.stripeRefundId = latest.stripeRefundId;
            } else {
              currentPayment.refundStatus = PaymentRefundStatus.REQUIRED;
            }

            const refundStatus = await this.processExpiredRefundWhileLocked(
              currentPayment,
              paymentToken,
            );
            if (
              refundStatus === PaymentRefundStatus.RECONCILIATION_REQUIRED ||
              refundStatus === PaymentRefundStatus.FAILED
            ) {
              throw new ServiceUnavailableException(
                'Refund requires reconciliation',
              );
            }
          } else if (confirmationOutcome !== 'confirmed') {
            throw new ServiceUnavailableException(
              'Booking confirmation outcome requires reconciliation',
            );
          } else {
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
                  bookingConfirmationStatus:
                    BookingConfirmationStatus.CONFIRMED,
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
