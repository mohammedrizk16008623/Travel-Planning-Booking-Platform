import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type Stripe from 'stripe';
import {
  BookingType,
  Payment,
  PaymentRefundStatus,
  PaymentStatus,
} from '../schemas/payment.schema';
import { toStripeMinorUnits } from '../stripe-booking-money';
import { BookingRefund, BookingRefundStatus } from './booking-refund.schema';

/** Gives the Stripe client when a refund is actually sent (tests fake it). */
export const REFUNDS_STRIPE = 'REFUNDS_STRIPE';
export type StripeProvider = () => Stripe;

/** The refund hook shape both booking modules already call (PAY-03). */
export interface RefundRequest {
  bookingId: string;
  userId: string;
  /** In the booking's currency, e.g. 150 or 99.5. */
  amount: number;
  /** One refund per booking and reason; defaults to 'cancellation'. */
  reason?: string;
}
export interface RefundOutcome {
  status: 'Pending' | 'Refunded' | 'Failed';
  refundId?: string;
}
export interface RefundPortImpl {
  issueRefund(input: RefundRequest): Promise<RefundOutcome>;
}

const OUTCOME: Record<BookingRefundStatus, RefundOutcome['status']> = {
  [BookingRefundStatus.REQUESTING]: 'Pending',
  [BookingRefundStatus.PENDING]: 'Pending',
  [BookingRefundStatus.SUCCEEDED]: 'Refunded',
  [BookingRefundStatus.FAILED]: 'Failed',
};

/**
 * PAY-03: refunds a cancelled (or changed) booking through the Stripe
 * Refunds API and records it. Used by the hotel and flight booking modules
 * through their refund ports.
 *
 * - The refund goes back to the PaymentIntent that paid the booking.
 * - Never more than what is left of that payment after earlier refunds.
 * - Each (booking, reason) is refunded at most once; a retry returns the
 *   recorded result, and Stripe's idempotency key covers a crash between
 *   the Stripe call and saving its result.
 */
@Injectable()
export class BookingRefundsService {
  private readonly logger = new Logger(BookingRefundsService.name);

  constructor(
    @InjectModel(Payment.name) private readonly paymentModel: Model<Payment>,
    @InjectModel(BookingRefund.name)
    private readonly refundModel: Model<BookingRefund>,
    @Inject(REFUNDS_STRIPE) private readonly stripe: StripeProvider,
  ) {}

  /** The refund port of one booking type. */
  forBookingType(bookingType: BookingType): RefundPortImpl {
    return { issueRefund: (input) => this.issueRefund(bookingType, input) };
  }

  async issueRefund(
    bookingType: BookingType,
    input: RefundRequest,
  ): Promise<RefundOutcome> {
    const reason = input.reason ?? 'cancellation';
    const key = { bookingType, bookingId: input.bookingId, reason };

    // Already requested for this reason: never twice.
    const existing = await this.refundModel.findOne(key).lean();
    if (
      existing?.stripeRefundId ||
      existing?.status === BookingRefundStatus.FAILED
    ) {
      return this.outcome(existing);
    }

    const payment = await this.paymentModel
      .findOne({
        bookingType,
        bookingId: input.bookingId,
        status: PaymentStatus.SUCCEEDED,
        stripePaymentIntentId: { $exists: true },
      })
      .sort({ createdAt: -1 })
      .lean();
    if (!payment?.stripePaymentIntentId) {
      return this.fail(key, existing, 'No successful payment for this booking');
    }

    let amountMinor: number;
    try {
      amountMinor = toStripeMinorUnits(input.amount, payment.currency);
    } catch {
      return this.fail(key, existing, `Invalid refund amount ${input.amount}`);
    }

    let record = existing;
    if (!record) {
      // A late-payment refund (expired hold) already returned everything.
      if (payment.refundStatus !== PaymentRefundStatus.NOT_REQUIRED) {
        return this.fail(key, null, 'The payment was already refunded');
      }
      const refunded = await this.refundedSoFar(payment._id);
      if (refunded + amountMinor > payment.amountMinor) {
        return this.fail(
          key,
          null,
          `Refund ${amountMinor} exceeds what is left of the payment (${payment.amountMinor - refunded})`,
        );
      }
      try {
        record = (
          await this.refundModel.create({
            ...key,
            paymentId: payment._id,
            amountMinor,
            currency: payment.currency,
          })
        ).toObject();
      } catch (error) {
        // The same refund requested at the same moment: the other request
        // sends it.
        if ((error as { code?: number }).code === 11000) {
          return { status: 'Pending' };
        }
        throw error;
      }
    }

    let refund: Stripe.Refund;
    try {
      refund = await this.stripe().refunds.create(
        {
          payment_intent: payment.stripePaymentIntentId,
          amount: record.amountMinor,
          metadata: {
            bookingType,
            bookingId: input.bookingId,
            reason,
            paymentId: payment._id.toString(),
          },
        },
        { idempotencyKey: `booking-refund-${record._id.toString()}` },
      );
    } catch (error) {
      // Not recorded as failed: the next attempt reuses the same idempotency
      // key, so Stripe never refunds twice.
      this.logger.warn(
        `Stripe refund failed for ${bookingType} booking ${input.bookingId}: ${String(error)}`,
      );
      throw error;
    }

    const status =
      refund.status === 'succeeded'
        ? BookingRefundStatus.SUCCEEDED
        : refund.status === 'failed' || refund.status === 'canceled'
          ? BookingRefundStatus.FAILED
          : BookingRefundStatus.PENDING;
    await this.refundModel.updateOne(
      { _id: record._id },
      { $set: { status, stripeRefundId: refund.id } },
    );
    return { status: OUTCOME[status], refundId: refund.id };
  }

  private async refundedSoFar(paymentId: Types.ObjectId): Promise<number> {
    const [result] = await this.refundModel.aggregate<{ total: number }>([
      {
        $match: { paymentId, status: { $ne: BookingRefundStatus.FAILED } },
      },
      { $group: { _id: null, total: { $sum: '$amountMinor' } } },
    ]);
    return result?.total ?? 0;
  }

  private outcome(record: {
    status: BookingRefundStatus;
    stripeRefundId?: string;
  }) {
    return {
      status: OUTCOME[record.status],
      ...(record.stripeRefundId ? { refundId: record.stripeRefundId } : {}),
    };
  }

  /** Records why a refund cannot be made (for manual follow-up). */
  private async fail(
    key: { bookingType: BookingType; bookingId: string; reason: string },
    existing: { _id: Types.ObjectId } | null,
    failureReason: string,
  ): Promise<RefundOutcome> {
    this.logger.warn(
      `Refund not possible for ${key.bookingType} booking ${key.bookingId} (${key.reason}): ${failureReason}`,
    );
    if (existing) {
      await this.refundModel.updateOne(
        { _id: existing._id },
        { $set: { status: BookingRefundStatus.FAILED, failureReason } },
      );
    }
    return { status: 'Failed' };
  }
}
