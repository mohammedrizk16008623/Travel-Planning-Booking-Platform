import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { Notification } from './schemas/notification.schema';
import { NotificationEmailService } from './notification-email.service';

/** 10 per page, like every other list in the API (GEN-05). */
export const NOTIFICATIONS_PAGE_SIZE = 10;

/**
 * What a module sends. Same shape as the NotificationsPort that the hotel
 * bookings module expects, so it can use this service as is.
 */
export interface NotificationInput {
  type: string;
  title: string;
  message: string;
  data?: Record<string, unknown>;
}

export interface NotifyOptions {
  /** At most one notification per (user, dedupeKey); see the schema. */
  dedupeKey?: string;
}

export interface NotificationView {
  id: string;
  type: string;
  title: string;
  message: string;
  data: Record<string, unknown>;
  read: boolean;
  readAt: Date | null;
  createdAt: Date;
}

export interface NotificationPage {
  items: NotificationView[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  /** Unread notifications in the whole inbox, for the bell badge. */
  unreadCount: number;
}

type NotificationSource = Notification & { _id: Types.ObjectId };

function toView(notification: NotificationSource): NotificationView {
  return {
    id: notification._id.toString(),
    type: notification.type,
    title: notification.title,
    message: notification.message,
    data: notification.data ?? {},
    read: notification.readAt !== null,
    readAt: notification.readAt,
    createdAt: notification.createdAt,
  };
}

/**
 * In-app notifications (section 6.7), shared by all modules.
 *
 * Other modules call notify(); users read and manage their own inbox through
 * NotificationsController. A user only ever sees and changes their own
 * notifications: every query is filtered by the logged-in user's id.
 */
@Injectable()
export class NotificationsService {
  constructor(
    @InjectModel(Notification.name)
    private readonly notificationModel: Model<Notification>,
    @Optional() private readonly email?: NotificationEmailService,
  ) {}

  /** Creates a notification for a user. */
  async notify(
    userId: string,
    notification: NotificationInput,
    options: NotifyOptions = {},
  ): Promise<void> {
    const fields = {
      userId: new Types.ObjectId(userId),
      type: notification.type,
      title: notification.title,
      message: notification.message,
      data: notification.data ?? {},
      readAt: null,
    };

    if (!options.dedupeKey) {
      await this.notificationModel.create(fields);
      await this.email?.sendNotification(userId, notification);
      return;
    }

    // Atomic "create if not there yet": two requests at the same moment
    // still produce one notification (the unique index backs this up).
    // userId and dedupeKey come from the filter on insert.
    const { userId: owner, ...content } = fields;
    try {
      const result = await this.notificationModel
        .updateOne(
          { userId: owner, dedupeKey: options.dedupeKey },
          { $setOnInsert: content },
          { upsert: true, runValidators: true },
        )
        .exec();
      if (result.upsertedCount === 1) {
        await this.email?.sendNotification(userId, notification);
      }
    } catch (error) {
      // A parallel upsert won the race: the notification exists already.
      if ((error as { code?: number }).code !== 11000) {
        throw error;
      }
    }
  }

  /** The user's inbox, newest first; optionally only unread ones. */
  async list(
    userId: string,
    page: number,
    unreadOnly: boolean,
  ): Promise<NotificationPage> {
    const owner = new Types.ObjectId(userId);
    const filter: Record<string, unknown> = { userId: owner };
    if (unreadOnly) {
      filter.readAt = null;
    }

    const [items, total, unreadCount] = await Promise.all([
      this.notificationModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * NOTIFICATIONS_PAGE_SIZE)
        .limit(NOTIFICATIONS_PAGE_SIZE)
        .lean<NotificationSource[]>()
        .exec(),
      this.notificationModel.countDocuments(filter).exec(),
      this.notificationModel
        .countDocuments({ userId: owner, readAt: null })
        .exec(),
    ]);

    return {
      items: items.map(toView),
      page,
      pageSize: NOTIFICATIONS_PAGE_SIZE,
      total,
      totalPages: Math.ceil(total / NOTIFICATIONS_PAGE_SIZE),
      unreadCount,
    };
  }

  async unreadCount(userId: string): Promise<{ unreadCount: number }> {
    const unreadCount = await this.notificationModel
      .countDocuments({ userId: new Types.ObjectId(userId), readAt: null })
      .exec();
    return { unreadCount };
  }

  /**
   * Marks one of the user's notifications as read. Already read keeps its
   * first read time. Someone else's notification is "not found".
   */
  async markRead(
    userId: string,
    notificationId: string,
  ): Promise<NotificationView> {
    const owned = {
      _id: new Types.ObjectId(notificationId),
      userId: new Types.ObjectId(userId),
    };
    await this.notificationModel
      .updateOne({ ...owned, readAt: null }, { $set: { readAt: new Date() } })
      .exec();
    const notification = await this.notificationModel
      .findOne(owned)
      .lean<NotificationSource>()
      .exec();
    if (!notification) {
      throw new NotFoundException('Notification not found');
    }
    return toView(notification);
  }

  async markAllRead(userId: string): Promise<{ updated: number }> {
    const result = await this.notificationModel
      .updateMany(
        { userId: new Types.ObjectId(userId), readAt: null },
        { $set: { readAt: new Date() } },
      )
      .exec();
    return { updated: result.modifiedCount };
  }

  /** Deletes one of the user's notifications. */
  async remove(userId: string, notificationId: string): Promise<void> {
    const result = await this.notificationModel
      .deleteOne({
        _id: new Types.ObjectId(notificationId),
        userId: new Types.ObjectId(userId),
      })
      .exec();
    if (result.deletedCount === 0) {
      throw new NotFoundException('Notification not found');
    }
  }
}
