import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Model, Types } from 'mongoose';
import type Stripe from 'stripe';

import {
  BookingType,
  FLIGHT_PAYMENT_TYPES,
  Payment,
  PaymentDocument,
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
import {
  partReason,
  publicRefundStatus,
  refundPartsFilter,
} from './refund-parts';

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

  /** The refund already made for this reason, all its parts together. */
  private async previousRefund(key: {
    bookingType: BookingType;
    bookingId: string;
    reason: string;
  }): Promise<RefundOutcome | null> {
    const parts = await this.refunds
      .find(refundPartsFilter(key))
      .sort({ _id: 1 })
      .exec();
    if (parts.length === 0) return null;
    const first = parts.find((part) => part.reason === key.reason) ?? parts[0];
    return {
      status: publicRefundStatus(parts.map((part) => part.status)),
      refundId: first._id.toString(),
    };
  }

  /**
   * How much of the refund comes from each charge: one charge when it can
   * cover all of it, otherwise several (FLT-27). Null when they cannot.
   */
  private async split(
    payments: PaymentDocument[],
    amountMinor: number,
  ): Promise<{ payment: PaymentDocument; amountMinor: number }[] | null> {
    // reserveRefund checks the balance of a single charge under its lock.
    if (payments.length === 1) return [{ payment: payments[0], amountMinor }];

    const charges: { payment: PaymentDocument; left: number }[] = [];
    for (const payment of payments) {
      const left =
        payment.amountMinor - (await this.allocatedAmount(payment._id));
      if (left > 0) charges.push({ payment, left });
    }
    const whole = charges.find(({ left }) => left >= amountMinor);
    if (whole) return [{ payment: whole.payment, amountMinor }];

    const parts: { payment: PaymentDocument; amountMinor: number }[] = [];
    let rest = amountMinor;
    for (const { payment, left } of charges) {
      if (rest === 0) break;
      const part = Math.min(left, rest);
      parts.push({ payment, amountMinor: part });
      rest -= part;
    }
    return rest === 0 ? parts : null;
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

    const existing = await this.previousRefund(key);

    // Existing attempts are never sent again directly.
    // A recovery service must first establish the Stripe outcome.
    if (existing) {
      return existing;
    }

    // The booking's own payment first, then the fare differences paid for
    // dearer flight changes (FLT-27). A charge refunded on its own, because
    // its hold had lapsed, has nothing left to give back.
    const payments = await this.payments
      .find({
        bookingType: {
          $in:
            bookingType === BookingType.FLIGHT
              ? FLIGHT_PAYMENT_TYPES
              : [bookingType],
        },
        bookingId: input.bookingId,
        status: PaymentStatus.SUCCEEDED,
        stripePaymentIntentId: { $type: 'string' },
        refundStatus: { $in: [PaymentRefundStatus.NOT_REQUIRED, null] },
      })
      .sort({ createdAt: 1 })
      .exec();

    if (payments.length === 0) {
      this.logger.warn(
        `Refund ineligible: no refundable payment for ${bookingType}:${input.bookingId}`,
      );
      return { status: 'Failed' };
    }

    const currency = payments[0].currency;
    let amountMinor: number;

    try {
      amountMinor = toStripeMinorUnits(input.amount, currency);
    } catch {
      return { status: 'Failed' };
    }

    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      return { status: 'Failed' };
    }

    await this.authorization.assertAuthorized(
      bookingType,
      input,
      currency,
      amountMinor,
    );

    const parts = await this.split(payments, amountMinor);
    const reserved: {
      record: BookingRefundDocument;
      payment: PaymentDocument;
    }[] = [];

    try {
      if (!parts || parts.some((p) => p.payment.currency !== currency)) {
        throw new ConflictException(
          'Refund exceeds the remaining refundable balance',
        );
      }
      // Every part is recorded before the first one is sent to Stripe.
      for (const [index, part] of parts.entries()) {
        reserved.push({
          payment: part.payment,
          record: await this.reserveRefund(
            part.payment,
            bookingType,
            input,
            partReason(reason, index),
            part.amountMinor,
          ),
        });
      }
    } catch (error) {
      if (error instanceof ConflictException) {
        this.logger.warn(error.message);
        return (await this.previousRefund(key)) ?? { status: 'Failed' };
      }
      throw error;
    }

    const statuses: BookingRefundStatus[] = [];
    for (const { record, payment } of reserved) {
      statuses.push(await this.sendToStripe(record, payment));
    }
    return {
      status: publicRefundStatus(statuses),
      refundId: reserved[0].record._id.toString(),
    };
  }

  /** Sends one recorded refund to Stripe, at most once, and saves the outcome. */
  private async sendToStripe(
    record: BookingRefundDocument,
    payment: PaymentDocument,
  ): Promise<BookingRefundStatus> {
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
      return current?.status ?? BookingRefundStatus.PENDING;
    }

    let stripeRefund: Stripe.Refund;

    try {
      stripeRefund = await this.stripe().refunds.create(
        {
          payment_intent: payment.stripePaymentIntentId,
          amount: claimed.amountMinor,
          metadata: {
            localRefundId: claimed._id.toString(),
            bookingType: claimed.bookingType,
            bookingId: claimed.bookingId,
            reason: claimed.reason,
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

      return BookingRefundStatus.RECONCILIATION_REQUIRED;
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

    return status;
  }
}
