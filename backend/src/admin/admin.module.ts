
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { AuthModule } from '../auth/auth.module';
import { UsersModule } from '../users/users.module';

import { Hotel, HotelSchema } from '../hotels/schemas/hotel.schema';
import {
  Itinerary,
  ItinerarySchema,
} from '../itineraries/schemas/itinerary.schema';

import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

import { ModeratorsController } from './moderators.controller';
import { ModeratorsService } from './moderators.service';

import { ModerationController } from './moderation.controller';
import { ModerationService } from './moderation.service';

import {
  ContentReport,
  ContentReportSchema,
} from './schemas/content-report.schema';

@Module({
  imports: [
    UsersModule,
    AuthModule,
    MongooseModule.forFeature([
      { name: Hotel.name, schema: HotelSchema },
      { name: ContentReport.name, schema: ContentReportSchema },
      { name: Itinerary.name, schema: ItinerarySchema },
    ]),
  ],
  controllers: [
    AdminController,
    ModeratorsController,
    ModerationController,
  ],
  providers: [
    AdminService,
    ModeratorsService,
    ModerationService,
  ],
})
export class AdminModule {}
