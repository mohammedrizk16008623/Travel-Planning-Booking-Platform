import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';

import { UsersModule } from '../users/users.module';
import { ActivitiesController } from './activities.controller';
import { ActivitiesService } from './activities.service';
import { ActivityImageAccessService } from './activity-image-access.service';
import { ActivityImagesController } from './activity-images.controller';
import { ItineraryJwtAuthGuard } from './auth/jwt-auth.guard';
import { TravelerOnlyGuard } from './auth/traveler-only.guard';
import { ItinerariesController } from './itineraries.controller';
import { ItineraryDaysController } from './itinerary-days.controller';
import { ItineraryDaysService } from './itinerary-days.service';
import { ItineraryCascadeService } from './itinerary-cascade.service';
import { ItinerariesService } from './itineraries.service';
import { Activity, ActivitySchema } from './schemas/activity.schema';
import { Itinerary, ItinerarySchema } from './schemas/itinerary.schema';
import {
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
  RefCitySchema,
  RefCountrySchema,
} from './schemas/reference-data.schema';
import { ImageStorageService } from './storage/image-storage.service';

@Module({
  imports: [
    // Read-only access to the User model (account status, author name).
    UsersModule,
    // Same secret as the login endpoint, so its tokens can be verified here.
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const secret = configService.get<string>('JWT_SECRET');
        if (!secret) {
          throw new Error('JWT_SECRET is not configured');
        }
        return { secret };
      },
    }),
    MongooseModule.forFeature([
      { name: Itinerary.name, schema: ItinerarySchema },
      { name: Activity.name, schema: ActivitySchema },
      { name: ITINERARY_COUNTRY_MODEL, schema: RefCountrySchema },
      { name: ITINERARY_CITY_MODEL, schema: RefCitySchema },
    ]),
  ],
  controllers: [
    ItinerariesController,
    ItineraryDaysController,
    ActivitiesController,
    ActivityImagesController,
  ],
  providers: [
    ItinerariesService,
    ItineraryDaysService,
    ActivitiesService,
    ActivityImageAccessService,
    ItineraryCascadeService,
    ImageStorageService,
    ItineraryJwtAuthGuard,
    TravelerOnlyGuard,
  ],
})
export class ItinerariesModule {}
