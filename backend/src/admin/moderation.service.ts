import {
  BadRequestException,
  Injectable,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { Itinerary } from '../itineraries/schemas/itinerary.schema';
import {
  ContentReport,
  ContentType,
  ReportStatus,
} from './schemas/content-report.schema';

type Resolution = 'dismiss' | 'hide' | 'delete';

@Injectable()
export class ModerationService {
  constructor(
    @InjectModel(ContentReport.name)
    private readonly reportModel: Model<ContentReport>,
    @InjectModel(Itinerary.name)
    private readonly itineraryModel: Model<Itinerary>,
  ) {}

  async listReports(
    status: string = ReportStatus.OPEN,
    pageText = '1',
    limitText = '10',
  ) {
    if (!Object.values(ReportStatus).includes(status as ReportStatus)) {
      throw new BadRequestException('Invalid report status');
    }

    const page = Number(pageText);
    const limit = Number(limitText);

    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 100
    ) {
      throw new BadRequestException('Invalid pagination');
    }

    const filter: { status: ReportStatus } = {
      status: status as ReportStatus,
    };

    const [reports, total] = await Promise.all([
      this.reportModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      this.reportModel.countDocuments(filter).exec(),
    ]);

    return {
      data: reports,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  private async moderateContent(
    type: ContentType,
    id: string,
    action: 'hide' | 'delete',
  ) {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid content ID');
    }

    if (type !== ContentType.ITINERARY) {
      throw new NotImplementedException(
        `Moderation for ${type} is not integrated yet`,
      );
    }

    if (action === 'hide') {
      const updated = await this.itineraryModel
        .findByIdAndUpdate(id, { $set: { isHidden: true } }, { new: true })
        .exec();

      if (!updated) {
        throw new NotFoundException('Itinerary not found');
      }
    } else {
      const deleted = await this.itineraryModel.findByIdAndDelete(id).exec();

      if (!deleted) {
        throw new NotFoundException('Itinerary not found');
      }
    }
  }

  async resolveReport(id: string, resolution: Resolution, adminId: string) {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid report ID');
    }

    if (!['dismiss', 'hide', 'delete'].includes(resolution)) {
      throw new BadRequestException('Invalid resolution');
    }

    const report = await this.reportModel.findById(id).exec();

    if (!report) {
      throw new NotFoundException('Report not found');
    }

    if (report.status !== ReportStatus.OPEN) {
      throw new BadRequestException('Report already resolved');
    }

    if (resolution !== 'dismiss') {
      await this.moderateContent(
        report.contentType,
        report.contentId.toString(),
        resolution,
      );
    }

    const status =
      resolution === 'dismiss'
        ? ReportStatus.DISMISSED
        : resolution === 'hide'
          ? ReportStatus.HIDDEN
          : ReportStatus.DELETED;

    const updated = await this.reportModel
      .findOneAndUpdate(
        { _id: report._id, status: ReportStatus.OPEN },
        {
          $set: {
            status,
            resolvedBy: new Types.ObjectId(adminId),
            resolvedAt: new Date(),
          },
        },
        { new: true },
      )
      .exec();

    if (!updated) {
      throw new BadRequestException('Report already resolved');
    }

    return {
      message: 'Report resolved successfully',
      report: updated,
    };
  }

  async deleteContent(type: string, id: string) {
    if (!Object.values(ContentType).includes(type as ContentType)) {
      throw new BadRequestException('Invalid content type');
    }

    await this.moderateContent(type as ContentType, id, 'delete');

    await this.reportModel.updateMany(
      {
        contentType: type as ContentType,
        contentId: new Types.ObjectId(id),
        status: ReportStatus.OPEN,
      },
      {
        $set: {
          status: ReportStatus.DELETED,
        },
      },
    );

    return { message: 'Content deleted successfully' };
  }
}
