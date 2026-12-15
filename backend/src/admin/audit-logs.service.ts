import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { LIST_PAGE_SIZE, parseListPage } from '../common/list-pagination';
import { AccountActivityService } from '../account-activity/account-activity.service';
import { AccountActivityAction } from '../account-activity/schemas/account-activity.schema';
import { AdminNamesService } from './admin-names.service';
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
    private readonly names: AdminNamesService,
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
    const page = parseListPage(query.page, query.limit);
    const limit = LIST_PAGE_SIZE;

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

    const targets = (type: string) =>
      logs.flatMap((log) => (log.targetType === type ? [log.targetId] : []));
    const [people, hotels, airlines] = await Promise.all([
      this.names.people([
        ...logs.map((log) => log.adminId),
        ...targets('User'),
      ]),
      this.names.hotels(targets('Hotel')),
      this.names.airlines(targets('Airline')),
    ]);
    const targetName = (type?: string, id?: string): string | null => {
      if (!id) return null;
      if (type === 'User') return people.get(id)?.name ?? null;
      if (type === 'Hotel') return hotels.get(id) ?? null;
      if (type === 'Airline') return airlines.get(id) ?? null;
      return null;
    };

    return {
      data: logs.map((log) => ({
        ...log,
        adminName: people.get(log.adminId.toString())?.name ?? null,
        targetName: targetName(log.targetType, log.targetId),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
