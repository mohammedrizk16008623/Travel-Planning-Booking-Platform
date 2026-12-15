import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { AccountActivityModule } from '../account-activity/account-activity.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { UsersModule } from '../users/users.module';

import { Airline, AirlineSchema } from '../airlines/schemas/airline.schema';
import { Hotel, HotelSchema } from '../hotels/schemas/hotel.schema';
import { BlogModule } from '../blog/blog.module';
import { HotelBookingsModule } from '../hotel-bookings/hotel-bookings.module';
import { ItinerariesModule } from '../itineraries/itineraries.module';

import { AdminNamesService } from './admin-names.service';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

import { AuditLog, AuditLogSchema } from './schemas/audit-log.schema';
import { AuditLogsController } from './audit-logs.controller';
import { AuditLogsService } from './audit-logs.service';

import { ModeratorsController } from './moderators.controller';
import { ModeratorsService } from './moderators.service';

import { ModerationController } from './moderation.controller';
import { ModerationService } from './moderation.service';
import { ReportsController } from './reports.controller';

import {
  ContentReport,
  ContentReportSchema,
} from './schemas/content-report.schema';

import {
  FlightBooking,
  FlightBookingSchema,
} from '../flight-bookings/schemas/flight-booking.schema';
import {
  HotelBooking,
  HotelBookingSchema,
} from '../hotel-bookings/schemas/hotel-booking.schema';
import { AdminAnalyticsController } from './admin-analytics.controller';
import { AdminAnalyticsService } from './admin-analytics.service';
import { AdminBookingsController } from './admin-bookings.controller';
import { AdminBookingsService } from './admin-bookings.service';
import { ProvidersController } from './providers.controller';
import { ProvidersService } from './providers.service';

@Module({
  imports: [
    AccountActivityModule,
    UsersModule,
    AuthModule,
    // GEN-01: account suspension / reactivation notifications.
    NotificationsModule,
    // GEN-09 / GEN-10: each content module's moderation hooks.
    BlogModule,
    HotelBookingsModule,
    ItinerariesModule,
    MongooseModule.forFeature([
      { name: AuditLog.name, schema: AuditLogSchema },
      { name: Hotel.name, schema: HotelSchema },
      { name: Airline.name, schema: AirlineSchema },
      { name: ContentReport.name, schema: ContentReportSchema },
      { name: FlightBooking.name, schema: FlightBookingSchema },
      { name: HotelBooking.name, schema: HotelBookingSchema },
    ]),
  ],
  controllers: [
    AdminController,
    AuditLogsController,
    ModeratorsController,
    ModerationController,
    ReportsController,
    AdminBookingsController,
    AdminAnalyticsController,
    ProvidersController,
  ],
  providers: [
    AdminNamesService,
    AdminService,
    AuditLogsService,
    ModeratorsService,
    ModerationService,
    AdminBookingsService,
    AdminAnalyticsService,
    ProvidersService,
  ],
})
export class AdminModule {}
