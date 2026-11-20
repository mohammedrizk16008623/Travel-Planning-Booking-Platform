import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { PaymentsService } from './payments.service';
import {
  Payment,
  PaymentRefundStatus,
  PaymentStatus,
} from './schemas/payment.schema';

/**
 * Cancels expired checkout intents and recovers late-payment refunds.
 *
 * A page is processed serially to limit Stripe rate pressure. Payment-level
 * leases in PaymentsService serialize this worker with webhook processing.
 * This worker does NOT replace the authoritative booking hold scheduler.
 */
@Injectable()
export class PaymentsRecoveryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaymentsRecoveryService.name);
  private readonly batchSize = 50;
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    @InjectModel(Payment.name)
    private readonly paymentModel: Model<Payment>,
    private readonly paymentsService: PaymentsService,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit(): void {
    if (
      this.configService.get<string>('PAYMENTS_RECOVERY_ENABLED') === 'false'
    ) {
      return;
    }

    const configured = Number(
      this.configService.get<string>('PAYMENTS_RECOVERY_INTERVAL_MS') ??
        '60000',
    );
    const interval = Number.isFinite(configured)
      ? Math.max(60_000, Math.floor(configured))
      : 60_000;

    this.logger.log(`Payment recovery enabled; interval ${interval}ms`);
    this.timer = setInterval(() => {
      void this.runOnce().catch((error: unknown) => {
        this.logger.error('Payment recovery cycle failed', error);
      });
    }, interval);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  /** Can be invoked explicitly by internal tests or an operations runner. */
  async runOnce(): Promise<{
    refundsExamined: number;
    cancellationsExamined: number;
    failures: number;
    skipped: boolean;
  }> {
    if (this.running) {
      return {
        refundsExamined: 0,
        cancellationsExamined: 0,
        failures: 0,
        skipped: true,
      };
    }

    this.running = true;
    const stats = {
      refundsExamined: 0,
      cancellationsExamined: 0,
      failures: 0,
      skipped: false,
    };

    try {
      // Refunds take priority: these are successful charges with an expired
      // booking, rather than simply cancellable unpaid PaymentIntents.
      await this.scan(
        {
          status: PaymentStatus.SUCCEEDED,
          refundStatus: {
            $in: [
              PaymentRefundStatus.REQUIRED,
              PaymentRefundStatus.REQUESTING,
              PaymentRefundStatus.PENDING,
              PaymentRefundStatus.RECONCILIATION_REQUIRED,
            ],
          },
        },
        async (id) => {
          stats.refundsExamined++;
          await this.paymentsService.recoverExpiredBookingRefund(id);
        },
        stats,
      );

      // The stored deadline narrows the scan. Legacy payments without a
      // deadline still use the booking provider's authoritative state.
      await this.scan(
        {
          status: {
            $in: [
              PaymentStatus.PENDING,
              PaymentStatus.PROCESSING,
              PaymentStatus.FAILED,
            ],
          },
          stripePaymentIntentId: { $exists: true, $ne: null },
          $or: [
            { holdExpiresAt: { $lte: new Date() } },
            { holdExpiresAt: null },
          ],
        },
        async (id) => {
          stats.cancellationsExamined++;
          await this.paymentsService.cancelPaymentForExpiredBooking(id);
        },
        stats,
      );

      if (stats.failures) {
        this.logger.warn(
          `Payment recovery completed with ${stats.failures} failures`,
        );
      }
      return stats;
    } finally {
      this.running = false;
    }
  }

  private async scan(
    conditions: Record<string, unknown>,
    action: (id: string) => Promise<unknown>,
    stats: { failures: number },
  ): Promise<void> {
    let after: Types.ObjectId | undefined;
    // Bounded scans prevent accidental unlimited Stripe API requests.
    // Subsequent cycles resume scanning from the beginning; _id order is stable.
    for (let pageNumber = 0; pageNumber < 10; pageNumber++) {
      const filter = after
        ? { ...conditions, _id: { $gt: after } }
        : conditions;
      const rows = await this.paymentModel
        .find(filter)
        .sort({ _id: 1 })
        .limit(this.batchSize)
        .select({ _id: 1 })
        .exec();

      if (!rows.length) return;
      for (const row of rows) {
        try {
          await action(row._id.toString());
        } catch (error: unknown) {
          stats.failures++;
          this.logger.warn(
            `Payment recovery deferred for ${row._id.toString()}: ${error instanceof Error ? error.message : 'Unknown error'}`,
          );
        }
      }
      after = rows[rows.length - 1]._id;
      if (rows.length < this.batchSize) return;
    }
  }
}
