import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';

import { UsersModule } from '../users/users.module';
import { ItineraryJwtAuthGuard } from './auth/jwt-auth.guard';
import { TravelerOnlyGuard } from './auth/traveler-only.guard';
import { ItinerariesController } from './itineraries.controller';
import { ItineraryDaysController } from './itinerary-days.controller';
import { ItineraryDaysService } from './itinerary-days.service';
import { ItinerariesService } from './itineraries.service';
import { Itinerary, ItinerarySchema } from './schemas/itinerary.schema';
import {
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
  RefCitySchema,
  RefCountrySchema,
} from './schemas/reference-data.schema';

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
      { name: ITINERARY_COUNTRY_MODEL, schema: RefCountrySchema },
      { name: ITINERARY_CITY_MODEL, schema: RefCitySchema },
    ]),
  ],
  controllers: [ItinerariesController, ItineraryDaysController],
  providers: [
    ItinerariesService,
    ItineraryDaysService,
    ItineraryJwtAuthGuard,
    TravelerOnlyGuard,
  ],
})
export class ItinerariesModule {}
