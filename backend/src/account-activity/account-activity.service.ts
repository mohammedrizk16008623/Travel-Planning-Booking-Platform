import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, QueryFilter, Types } from 'mongoose';
import { LIST_PAGE_SIZE } from '../common/list-pagination';
import { AccountActivityQueryDto } from './dto/account-activity-query.dto';
import {
  AccountActivity,
  AccountActivityAction,
} from './schemas/account-activity.schema';

@Injectable()
export class AccountActivityService {
  private readonly logger = new Logger(AccountActivityService.name);

  constructor(
    @InjectModel(AccountActivity.name)
    private readonly activityModel: Model<AccountActivity>,
  ) {}

  async record(
    userId: string | Types.ObjectId,
    action: AccountActivityAction,
    actorId?: string,
  ): Promise<void> {
    try {
      await this.activityModel.create({ userId, action, actorId });
    } catch {
      // Preserve the response when an event write fails after an account change.
      this.logger.error(`Could not record account activity (${action})`);
    }
  }

  async list(
    userId: string,
    query: AccountActivityQueryDto,
    includeActor = false,
  ) {
    const { page = 1, action, startDate, endDate } = query;
    const limit = LIST_PAGE_SIZE;
    const start = startDate ? new Date(startDate) : undefined;
    const end = endDate ? new Date(endDate) : undefined;

    if (
      (start && Number.isNaN(start.getTime())) ||
      (end && Number.isNaN(end.getTime())) ||
      (start && end && start > end)
    ) {
      throw new BadRequestException('Invalid date range');
    }

    const filter: QueryFilter<AccountActivity> = { userId };
    if (action) filter.action = action;
    if (start || end) {
      filter.createdAt = {
        ...(start && { $gte: start }),
        ...(end && { $lte: end }),
      };
    }

    const [entries, total] = await Promise.all([
      this.activityModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      this.activityModel.countDocuments(filter).exec(),
    ]);

    return {
      data: entries.map((entry) => ({
        id: entry._id.toString(),
        action: entry.action,
        createdAt: entry.createdAt,
        ...(includeActor && { actorId: entry.actorId?.toString() ?? null }),
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }
}
