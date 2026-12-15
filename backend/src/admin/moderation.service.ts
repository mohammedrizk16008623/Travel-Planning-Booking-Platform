import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { LIST_PAGE_SIZE, parseListPage } from '../common/list-pagination';
import { CommentsService } from '../blog/comments.service';
import { PostsService } from '../blog/posts.service';
import { ReviewsService } from '../hotel-bookings/reviews.service';
import { ItineraryModerationService } from '../itineraries/itinerary-moderation.service';
import { UserRole } from '../users/schemas/user.schema';
import { AdminNamesService } from './admin-names.service';
import { AuditLogsService } from './audit-logs.service';
import { CreateReportDto } from './dto/create-report.dto';
import { Resolution } from './dto/moderation.dto';
import {
  ContentReport,
  ContentType,
  ReportStatus,
} from './schemas/content-report.schema';

/**
 * What the moderation flow needs from the module that owns a content type.
 * Each module does its own clean-up (comment counts, hotel ratings, image
 * files, an itinerary's days and activities), so nothing is left behind.
 */
interface ContentHandler {
  read(id: Types.ObjectId, adminId: string): Promise<unknown>;
  isPubliclyVisible(id: Types.ObjectId): Promise<boolean>;
  setHidden(id: Types.ObjectId, isHidden: boolean): Promise<void>;
  remove(id: Types.ObjectId): Promise<void>;
}

const STATUS_FOR: Record<Resolution, ReportStatus> = {
  dismiss: ReportStatus.DISMISSED,
  hide: ReportStatus.HIDDEN,
  delete: ReportStatus.DELETED,
};

/**
 * GEN-09: users report content. GEN-10: admins list open reports and resolve
 * them (dismiss, hide, delete), or hide or delete any content directly.
 * GEN-07: every admin action is audit-logged.
 */
@Injectable()
export class ModerationService {
  private readonly handlers: Record<ContentType, ContentHandler>;

  constructor(
    @InjectModel(ContentReport.name)
    private readonly reportModel: Model<ContentReport>,
    private readonly auditLogs: AuditLogsService,
    private readonly names: AdminNamesService,
    posts: PostsService,
    comments: CommentsService,
    reviews: ReviewsService,
    itineraries: ItineraryModerationService,
  ) {
    this.handlers = {
      [ContentType.POST]: {
        read: (id, adminId) =>
          posts.findOne(
            id.toString(),
            { userId: adminId, name: '', role: UserRole.ADMIN },
            1,
          ),
        isPubliclyVisible: (id) => posts.isPubliclyVisible(id),
        setHidden: (id, hidden) => posts.setHidden(id, hidden),
        remove: (id) => posts.adminRemove(id),
      },
      [ContentType.COMMENT]: {
        read: (id) => comments.getForModeration(id),
        isPubliclyVisible: (id) => comments.isPubliclyVisible(id),
        setHidden: (id, hidden) => comments.setHidden(id.toString(), hidden),
        remove: (id) => comments.adminRemove(id),
      },
      [ContentType.REVIEW]: {
        read: (id) => reviews.getForModeration(id),
        isPubliclyVisible: (id) => reviews.isPubliclyVisible(id),
        setHidden: (id, hidden) => reviews.setHidden(id, hidden),
        remove: (id) => reviews.adminRemove(id),
      },
      [ContentType.ITINERARY]: {
        read: (id) => itineraries.getForModeration(id),
        isPubliclyVisible: (id) => itineraries.isPubliclyVisible(id),
        setHidden: (id, hidden) => itineraries.setHidden(id, hidden),
        remove: (id) => itineraries.remove(id),
      },
    };
  }

  readContent(type: ContentType, id: string, adminId: string) {
    return this.handlers[type].read(new Types.ObjectId(id), adminId);
  }

  /**
   * GEN-09: report content the user can see, with a reason, at most once per
   * item (the unique index on reporter + content enforces it, also for two
   * requests at the same moment).
   */
  async createReport(reporterId: string, dto: CreateReportDto) {
    const contentId = new Types.ObjectId(dto.contentId);

    if (!(await this.handlers[dto.contentType].isPubliclyVisible(contentId))) {
      throw new NotFoundException('Content not found');
    }

    try {
      const report = await this.reportModel.create({
        reporterId: new Types.ObjectId(reporterId),
        contentType: dto.contentType,
        contentId,
        reason: dto.reason,
      });
      return {
        message: 'Report submitted',
        report: {
          id: report._id.toString(),
          contentType: report.contentType,
          contentId: dto.contentId,
          reason: report.reason,
          status: report.status,
          createdAt: report.createdAt,
        },
      };
    } catch (error) {
      if ((error as { code?: unknown }).code === 11000) {
        throw new ConflictException('You have already reported this item');
      }
      throw error;
    }
  }

  async listReports(
    status: string = ReportStatus.OPEN,
    pageText = '1',
    limitText = '10',
  ) {
    if (!Object.values(ReportStatus).includes(status as ReportStatus)) {
      throw new BadRequestException('Invalid report status');
    }

    const page = parseListPage(pageText, limitText);
    const limit = LIST_PAGE_SIZE;

    const filter: { status: ReportStatus } = {
      status: status as ReportStatus,
    };

    const [reports, total] = await Promise.all([
      this.reportModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      this.reportModel.countDocuments(filter).exec(),
    ]);

    const reporters = await this.names.people(
      reports.map((report) => report.reporterId),
    );

    return {
      data: reports.map((report) => ({
        ...report,
        reporterName: reporters.get(report.reporterId.toString())?.name ?? null,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * GEN-10: resolve an open report. The report is claimed first (atomically),
   * so two admins cannot resolve it in two different ways; if the action on
   * the content then fails, the claim is undone. Hiding or deleting the
   * content also closes the other open reports about it.
   */
  async resolveReport(id: string, resolution: Resolution, adminId: string) {
    const status = STATUS_FOR[resolution];
    const admin = new Types.ObjectId(adminId);

    const report = await this.reportModel
      .findOneAndUpdate(
        { _id: new Types.ObjectId(id), status: ReportStatus.OPEN },
        { $set: { status, resolvedBy: admin, resolvedAt: new Date() } },
        { new: true },
      )
      .exec();

    if (!report) {
      if (!(await this.reportModel.exists({ _id: id }).exec())) {
        throw new NotFoundException('Report not found');
      }
      throw new ConflictException('Report already resolved');
    }

    if (resolution !== 'dismiss') {
      try {
        await this.applyToContent(
          report.contentType,
          report.contentId,
          resolution,
        );
      } catch (error) {
        await this.reportModel
          .updateOne(
            { _id: report._id, status },
            {
              $set: {
                status: ReportStatus.OPEN,
                resolvedBy: null,
                resolvedAt: null,
              },
            },
          )
          .exec();
        throw error;
      }
      await this.closeOpenReports(
        report.contentType,
        report.contentId,
        status,
        admin,
      );
    }

    await this.auditLogs.recordAction(
      adminId,
      resolution === 'dismiss'
        ? 'REPORT_DISMISSED'
        : resolution === 'hide'
          ? 'CONTENT_HIDDEN'
          : 'CONTENT_DELETED',
      report.contentType,
      report.contentId.toString(),
      { reportId: report._id.toString() },
    );

    return {
      message: 'Report resolved successfully',
      report,
    };
  }

  /** GEN-10: hide any post, comment, review or itinerary directly. */
  async hideContent(type: ContentType, id: string, adminId: string) {
    return this.moderateDirectly(type, id, 'hide', adminId);
  }

  /** GEN-10: delete any post, comment, review or itinerary directly. */
  async deleteContent(type: ContentType, id: string, adminId: string) {
    return this.moderateDirectly(type, id, 'delete', adminId);
  }

  private async moderateDirectly(
    type: ContentType,
    id: string,
    action: 'hide' | 'delete',
    adminId: string,
  ) {
    const contentId = new Types.ObjectId(id);
    await this.applyToContent(type, contentId, action);
    await this.closeOpenReports(
      type,
      contentId,
      STATUS_FOR[action],
      new Types.ObjectId(adminId),
    );
    await this.auditLogs.recordAction(
      adminId,
      action === 'hide' ? 'CONTENT_HIDDEN' : 'CONTENT_DELETED',
      type,
      id,
    );
    return {
      message:
        action === 'hide'
          ? 'Content hidden successfully'
          : 'Content deleted successfully',
    };
  }

  private async applyToContent(
    type: ContentType,
    id: Types.ObjectId,
    action: 'hide' | 'delete',
  ): Promise<void> {
    const handler = this.handlers[type];
    if (action === 'hide') {
      await handler.setHidden(id, true);
      return;
    }
    try {
      await handler.remove(id);
    } catch (error) {
      // Already deleted (by its author or another admin): the goal is met.
      if (!(error instanceof NotFoundException)) throw error;
    }
  }

  /** The content is hidden or gone: its other open reports are settled. */
  private async closeOpenReports(
    type: ContentType,
    contentId: Types.ObjectId,
    status: ReportStatus,
    admin: Types.ObjectId,
  ): Promise<void> {
    await this.reportModel
      .updateMany(
        { contentType: type, contentId, status: ReportStatus.OPEN },
        { $set: { status, resolvedBy: admin, resolvedAt: new Date() } },
      )
      .exec();
  }
}
