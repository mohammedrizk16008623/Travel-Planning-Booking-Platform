
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import {
  BookingRefund,
  BookingRefundStatus,
} from './booking-refund.schema';
import { RefundReconciliationService } from './refund-reconciliation.service';

@Injectable()
export class RefundRecoveryService
  implements OnModuleInit, OnModuleDestroy {
  private readonly logger =
    new Logger(RefundRecoveryService.name);

  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    @InjectModel(BookingRefund.name)
    private readonly refunds: Model<BookingRefund>,
    private readonly reconciliation: RefundReconciliationService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    if (
      this.config.get<string>('REFUND_RECOVERY_ENABLED') === 'false'
    ) {
      return;
    }

    const configured = Number(
      this.config.get<string>('REFUND_RECOVERY_INTERVAL_MS') ??
        '60000',
    );

    const interval = Number.isFinite(configured)
      ? Math.max(60_000, Math.floor(configured))
      : 60_000;

    this.timer = setInterval(() => {
      void this.runOnce().catch((error: unknown) => {
        this.logger.error(
          `Refund recovery cycle failed: ${String(error)}`,
        );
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

  async runOnce(): Promise<{
    examined: number;
    failures: number;
    skipped: boolean;
  }> {
    if (this.running) {
      return {
        examined: 0,
        failures: 0,
        skipped: true,
      };
    }

    this.running = true;

    const result = {
      examined: 0,
      failures: 0,
      skipped: false,
    };

    try {
      const rows = await this.refunds
        .find({
          $or: [
            {
              status: {
                $in: [
                  BookingRefundStatus.READY,
                  BookingRefundStatus.REQUESTING,
                  BookingRefundStatus.PENDING,
                  BookingRefundStatus.RECONCILIATION_REQUIRED,
                ],
              },
            },
            {
              status: {
                $in: [
                  BookingRefundStatus.SUCCEEDED,
                  BookingRefundStatus.FAILED,
                ],
              },
              notificationSentAt: null,
            },
          ],
        })
        .sort({ lastReconciledAt: 1, _id: 1 })
        .limit(100)
        .select({ _id: 1 })
        .exec();

      for (const row of rows) {
        try {
          result.examined += 1;

          await this.reconciliation.reconcile(
            row._id.toString(),
          );
        } catch (error) {
          result.failures += 1;

          this.logger.warn(
            `Refund ${row._id.toString()} recovery deferred: ${String(error)}`,
          );
        }
      }

      return result;
    } finally {
      this.running = false;
    }
  }
}
