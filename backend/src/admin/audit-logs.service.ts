import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AccountActivityService } from '../account-activity/account-activity.service';
import { AccountActivityAction } from '../account-activity/schemas/account-activity.schema';
import { AuditLog } from './schemas/audit-log.schema';

const ACCOUNT_ACTIONS = new Map<string, AccountActivityAction>(
  [
    AccountActivityAction.ACCOUNT_SUSPENDED,
    AccountActivityAction.ACCOUNT_REACTIVATED,
    AccountActivityAction.PASSWORD_RESET,
    AccountActivityAction.MODERATOR_CREATED,
  ].map((action) => [action, action] as const),
);

@Injectable()
export class AuditLogsService {
  constructor(
    @InjectModel(AuditLog.name)
    private readonly auditLogModel: Model<AuditLog>,
    private readonly activity: AccountActivityService,
  ) {}

  // GEN-07: Record an administrative action.
  async recordAction(
    adminId: string,
    action: string,
    targetType?: string,
    targetId?: string,
    details: Record<string, unknown> = {},
  ): Promise<void> {
    await this.auditLogModel.create({
      adminId,
      action,
      targetType,
      targetId,
      details,
    });

    const accountAction = ACCOUNT_ACTIONS.get(action);
    if (targetType === 'User' && targetId && accountAction) {
      await this.activity.record(targetId, accountAction, adminId);
    }
  }

  async listAuditLogs(query: {
    page?: string;
    limit?: string;
    action?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const parseNumber = (
      value: string | undefined,
      fallback: number,
      max: number,
    ) => {
      if (value === undefined) return fallback;

      if (!/^[1-9]\d*$/.test(value)) {
        throw new BadRequestException('Invalid pagination');
      }

      const number = Number(value);

      if (!Number.isSafeInteger(number) || number > max) {
        throw new BadRequestException('Invalid pagination');
      }

      return number;
    };

    const page = parseNumber(query.page, 1, 1000000);
    const limit = parseNumber(query.limit, 10, 100);

    const filter: {
      action?: string;
      createdAt?: {
        $gte?: Date;
        $lte?: Date;
      };
    } = {};

    if (query.action) {
      filter.action = query.action;
    }

    if (query.startDate || query.endDate) {
      filter.createdAt = {};

      if (query.startDate) {
        const start = new Date(query.startDate);

        if (Number.isNaN(start.getTime())) {
          throw new BadRequestException('Invalid start date');
        }

        filter.createdAt.$gte = start;
      }

      if (query.endDate) {
        const end = new Date(query.endDate);

        if (Number.isNaN(end.getTime())) {
          throw new BadRequestException('Invalid end date');
        }

        filter.createdAt.$lte = end;
      }

      if (
        filter.createdAt.$gte &&
        filter.createdAt.$lte &&
        filter.createdAt.$gte > filter.createdAt.$lte
      ) {
        throw new BadRequestException('Invalid date range');
      }
    }

    const [logs, total] = await Promise.all([
      this.auditLogModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),

      this.auditLogModel.countDocuments(filter).exec(),
    ]);

    return {
      data: logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
