import { Injectable, Logger } from '@nestjs/common';

import {
  NotificationInput,
  NotificationsService,
} from '../notifications/notifications.service';

/**
 * How flight bookings send in-app notifications (GEN-01), through the
 * team's shared NotificationsService.
 *
 * Every notification is sent after the booking change is saved, so a failed
 * notification must not turn a successful booking action into an error: it
 * is logged instead. A dedupe key makes a retried action (e.g. finishing an
 * interrupted flight cancellation) notify each user only once.
 */
@Injectable()
export class FlightNotifier {
  private readonly logger = new Logger(FlightNotifier.name);

  constructor(private readonly notifications: NotificationsService) {}

  /** Sends one notification; never throws. */
  async notify(
    userId: string,
    notification: NotificationInput,
    dedupeKey?: string,
  ): Promise<void> {
    try {
      await this.notifications.notify(userId, notification, { dedupeKey });
    } catch (error) {
      this.logger.warn(
        `Could not store notification '${notification.type}': ${String(error)}`,
      );
    }
  }

  /**
   * Sends the same notification to several users (e.g. every traveller of a
   * cancelled flight), once per user.
   */
  async notifyMany(
    userIds: string[],
    notification: NotificationInput,
    dedupeKey?: string,
  ): Promise<void> {
    await Promise.all(
      [...new Set(userIds)].map((userId) =>
        this.notify(userId, notification, dedupeKey),
      ),
    );
  }
}
