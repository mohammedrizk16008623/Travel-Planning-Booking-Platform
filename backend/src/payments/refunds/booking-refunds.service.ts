import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Model, Types } from 'mongoose';
import type Stripe from 'stripe';

import {
  BookingType,
  Payment,
  PaymentRefundStatus,
  PaymentStatus,
} from '../schemas/payment.schema';
import { toStripeMinorUnits } from '../stripe-booking-money';
import {
  BookingRefund,
  BookingRefundDocument,
  BookingRefundStatus,
} from './booking-refund.schema';
import { RefundAuthorizationService } from './refund-authorization.service';

export const REFUNDS_STRIPE = 'REFUNDS_STRIPE';
export type StripeProvider = () => Stripe;

export interface RefundRequest {
  bookingId: string;
  userId: string;
  amount: number;
  reason?: string;
}

export interface RefundOutcome {
  status: 'Pending' | 'Refunded' | 'Failed';
  // The application's BookingRefund ID, not Stripe's re_... ID.
  refundId?: string;
}

export interface RefundPortImpl {
  issueRefund(input: RefundRequest): Promise<RefundOutcome>;
}

const LOCK_MS = 30_000;

function publicStatus(status: BookingRefundStatus): RefundOutcome['status'] {
  if (status === BookingRefundStatus.SUCCEEDED) return 'Refunded';
  if (status === BookingRefundStatus.FAILED) return 'Failed';
  return 'Pending';
}

@Injectable()
export class BookingRefundsService {
  private readonly logger = new Logger(BookingRefundsService.name);

  constructor(
    @InjectModel(Payment.name)
    private readonly payments: Model<Payment>,
    @InjectModel(BookingRefund.name)
    private readonly refunds: Model<BookingRefund>,
    @Inject(REFUNDS_STRIPE)
    private readonly stripe: StripeProvider,
    private readonly authorization: RefundAuthorizationService,
  ) {}

  forBookingType(bookingType: BookingType): RefundPortImpl {
    return {
      issueRefund: (input) => this.issueRefund(bookingType, input),
    };
  }

  private result(refund: BookingRefundDocument): RefundOutcome {
    return {
      status: publicStatus(refund.status),
      refundId: refund._id.toString(),
    };
  }

  private async acquirePaymentLock(paymentId: Types.ObjectId) {
    const token = randomUUID();
    const now = new Date();

    const payment = await this.payments
      .findOneAndUpdate(
        {
          _id: paymentId,
          $or: [
            { refundAllocationLockToken: { $exists: false } },
            { refundAllocationLockToken: null },
            { refundAllocationLockUntil: { $lte: now } },
          ],
        },
        {
          $set: {
            refundAllocationLockToken: token,
            refundAllocationLockUntil: new Date(now.getTime() + LOCK_MS),
          },
        },
        { new: true },
      )
      .exec();

    if (!payment) {
      throw new ConflictException('Another refund allocation is in progress');
    }

    return token;
  }

  private async releasePaymentLock(paymentId: Types.ObjectId, token: string) {
    await this.payments
      .updateOne(
        {
          _id: paymentId,
          refundAllocationLockToken: token,
        },
        {
          $unset: {
            refundAllocationLockToken: '',
            refundAllocationLockUntil: '',
          },
        },
      )
      .exec();
  }

  private async allocatedAmount(paymentId: Types.ObjectId): Promise<number> {
    const rows = await this.refunds
      .aggregate<{ total: number }>([
        {
          $match: {
            paymentId,
            status: { $ne: BookingRefundStatus.FAILED },
          },
        },
        {
          $group: {
            _id: null,
            total: { $sum: '$amountMinor' },
          },
        },
      ])
      .exec();

    return rows[0]?.total ?? 0;
  }

  private async reserveRefund(
    payment: Payment & { _id: Types.ObjectId },
    bookingType: BookingType,
    input: RefundRequest,
    reason: string,
    amountMinor: number,
  ): Promise<BookingRefundDocument> {
    const token = await this.acquirePaymentLock(payment._id);

    try {
      const key = {
        bookingType,
        bookingId: input.bookingId,
        reason,
      };

      const previous = await this.refunds.findOne(key).exec();

      if (previous) {
        if (
          previous.paymentId.toString() !== payment._id.toString() ||
          previous.amountMinor !== amountMinor ||
          previous.currency !== payment.currency
        ) {
          throw new ConflictException(
            'Refund operation does not match the existing record',
          );
        }

        return previous;
      }

      const allocated = await this.allocatedAmount(payment._id);

      if (allocated + amountMinor > payment.amountMinor) {
        throw new ConflictException(
          'Refund exceeds the remaining refundable balance',
        );
      }

      try {
        return await this.refunds.create({
          ...key,
          paymentId: payment._id,
          amountMinor,
          currency: payment.currency,
          status: BookingRefundStatus.READY,
        });
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) {
          throw error;
        }

        const concurrent = await this.refunds.findOne(key).exec();

        if (!concurrent) throw error;

        return concurrent;
      }
    } finally {
      await this.releasePaymentLock(payment._id, token);
    }
  }

  async issueRefund(
    bookingType: BookingType,
    input: RefundRequest,
  ): Promise<RefundOutcome> {
    const reason = input.reason ?? 'cancellation';
    const key = {
      bookingType,
      bookingId: input.bookingId,
      reason,
    };

    const existing = await this.refunds.findOne(key).exec();

    // Existing attempts are never sent again directly.
    // A recovery service must first establish the Stripe outcome.
    if (existing) {
      return this.result(existing);
    }

    const payment = await this.payments
      .findOne({
        bookingType,
        bookingId: input.bookingId,
        status: PaymentStatus.SUCCEEDED,
        stripePaymentIntentId: { $type: 'string' },
      })
      .sort({ createdAt: -1 })
      .exec();

    if (!payment?.stripePaymentIntentId) {
      this.logger.warn(
        `Refund ineligible: no successful payment for ${bookingType}:${input.bookingId}`,
      );
      return { status: 'Failed' };
    }

    if (
      payment.refundStatus &&
      payment.refundStatus !== PaymentRefundStatus.NOT_REQUIRED
    ) {
      return { status: 'Failed' };
    }

    let amountMinor: number;

    try {
      amountMinor = toStripeMinorUnits(input.amount, payment.currency);
    } catch {
      return { status: 'Failed' };
    }

    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      return { status: 'Failed' };
    }

    let record: BookingRefundDocument;

    await this.authorization.assertAuthorized(
      bookingType,
      input,
      payment.currency,
      amountMinor,
    );

    try {
      record = await this.reserveRefund(
        payment,
        bookingType,
        input,
        reason,
        amountMinor,
      );
    } catch (error) {
      if (error instanceof ConflictException) {
        this.logger.warn(error.message);
        return { status: 'Failed' };
      }
      throw error;
    }

    // READY -> REQUESTING is a single atomic claim.
    // The losing process must not submit a second Stripe operation.
    const claimed = await this.refunds
      .findOneAndUpdate(
        {
          _id: record._id,
          status: BookingRefundStatus.READY,
        },
        {
          $set: {
            status: BookingRefundStatus.REQUESTING,
          },
        },
        { new: true },
      )
      .exec();

    if (!claimed) {
      const current = await this.refunds.findById(record._id).exec();
      return current ? this.result(current) : { status: 'Pending' };
    }

    let stripeRefund: Stripe.Refund;

    try {
      stripeRefund = await this.stripe().refunds.create(
        {
          payment_intent: payment.stripePaymentIntentId,
          amount: claimed.amountMinor,
          metadata: {
            localRefundId: claimed._id.toString(),
            bookingType,
            bookingId: input.bookingId,
            reason,
            paymentId: payment._id.toString(),
          },
        },
        {
          idempotencyKey: `booking-refund-${claimed._id.toString()}`,
        },
      );
    } catch (error) {
      // A timeout may occur AFTER Stripe creates the refund.
      // Keep this operation unresolved, not Failed.
      this.logger.warn(
        `Refund ${claimed._id.toString()} needs reconciliation: ${String(error)}`,
      );

      await this.refunds
        .updateOne(
          { _id: claimed._id },
          {
            $set: {
              status: BookingRefundStatus.RECONCILIATION_REQUIRED,
              reconciliationError: 'Stripe result could not be confirmed',
            },
          },
        )
        .exec();

      return {
        status: 'Pending',
        refundId: claimed._id.toString(),
      };
    }

    const stripeStatus = stripeRefund.status;

    const status =
      stripeStatus === 'succeeded'
        ? BookingRefundStatus.SUCCEEDED
        : stripeStatus === 'failed' || stripeStatus === 'canceled'
          ? BookingRefundStatus.FAILED
          : BookingRefundStatus.PENDING;

    await this.refunds
      .updateOne(
        { _id: claimed._id },
        {
          $set: {
            status,
            stripeRefundId: stripeRefund.id,
            lastReconciledAt: new Date(),
            ...(status === BookingRefundStatus.SUCCEEDED ||
            status === BookingRefundStatus.FAILED
              ? { resolvedAt: new Date() }
              : {}),
          },
        },
      )
      .exec();

    return {
      status: publicStatus(status),
      refundId: claimed._id.toString(),
    };
  }
}
