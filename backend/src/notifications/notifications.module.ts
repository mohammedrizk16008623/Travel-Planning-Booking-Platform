import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';

import { AuthModule } from '../auth/auth.module';
import { UsersModule } from '../users/users.module';
import { NotificationEmailService } from './notification-email.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import {
  Notification,
  NotificationSchema,
} from './schemas/notification.schema';

/**
 * In-app notifications (section 6.7), shared by all modules.
 *
 * To send one from your module: import NotificationsModule, inject
 * NotificationsService and call
 *   notify(userId, { type, title, message, data })
 * The hotel bookings' NotificationsPort has this exact shape, so it can be
 * provided with `{ provide: HOTEL_NOTIFICATIONS_PORT, useExisting:
 * NotificationsService }`.
 */
@Module({
  imports: [
    // The team's shared login guard (JwtAuthGuard).
    AuthModule,
    ConfigModule,
    UsersModule,
    MongooseModule.forFeature([
      { name: Notification.name, schema: NotificationSchema },
    ]),
  ],
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationEmailService],
  exports: [NotificationsService, NotificationEmailService],
})
export class NotificationsModule {}
