import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';

import { FlightBookingsModule } from '../flight-bookings/flight-bookings.module';
import { HotelBookingsModule } from '../hotel-bookings/hotel-bookings.module';
import { HotelsModule } from '../hotels/hotels.module';
import { UsersModule } from '../users/users.module';
import { ActivitiesController } from './activities.controller';
import { ActivitiesService } from './activities.service';
import { ActivityImageAccessService } from './activity-image-access.service';
import { ActivityImagesController } from './activity-images.controller';
import { ItineraryJwtAuthGuard } from './auth/jwt-auth.guard';
import { TravelerOnlyGuard } from './auth/traveler-only.guard';
import { BudgetEntriesController } from './budget-entries.controller';
import { BudgetEntriesService } from './budget-entries.service';
import { BudgetSummaryController } from './budget-summary.controller';
import { BudgetSummaryService } from './budget-summary.service';
import {
  ExchangeRate,
  ExchangeRateSchema,
} from './exchange-rates/exchange-rate.schema';
import { ExchangeRatesService } from './exchange-rates/exchange-rates.service';
import { FETCH_FN, FxRatesClient } from './exchange-rates/fxrates-client';
import { ItinerariesController } from './itineraries.controller';
import { ItinerariesService } from './itineraries.service';
import { ItineraryModerationService } from './itinerary-moderation.service';
import { ItineraryCascadeService } from './itinerary-cascade.service';
import { ItineraryDaysController } from './itinerary-days.controller';
import { ItineraryBookingsController } from './itinerary-bookings.controller';
import { ItineraryBookingsService } from './itinerary-bookings.service';
import { ItineraryDaysService } from './itinerary-days.service';

// ITN-25: Itinerary hotel search
import { ItineraryHotelsController } from './itinerary-hotels.controller';
import { ItineraryHotelsService } from './itinerary-hotels.service';

// ITN-26: Itinerary flight integration
import { ItineraryFlightsController } from './itinerary-flights.controller';
import { ItineraryFlightsService } from './itinerary-flights.service';

// ITN-28: Export itinerary as PDF
import { ItineraryPdfController } from './pdf/itinerary-pdf.controller';
import { ItineraryPdfService } from './pdf/itinerary-pdf.service';

import { PublicItinerariesController } from './public-itineraries.controller';
import { PublicItinerariesService } from './public-itineraries.service';
import { ReferenceDataService } from './reference-data.service';
import { Activity, ActivitySchema } from './schemas/activity.schema';
import { BudgetEntry, BudgetEntrySchema } from './schemas/budget-entry.schema';
import {
  ItineraryBooking,
  ItineraryBookingSchema,
} from './schemas/itinerary-booking.schema';
import { Itinerary, ItinerarySchema } from './schemas/itinerary.schema';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
  RefAirportSchema,
  RefCitySchema,
  RefCountrySchema,
} from './schemas/reference-data.schema';
import {
  TransportCost,
  TransportCostSchema,
} from './schemas/transport-cost.schema';
import { ImageStorageService } from './storage/image-storage.service';
import { TransportCostsController } from './transport-costs.controller';
import { TransportCostsService } from './transport-costs.service';

@Module({
  imports: [
    // Read-only access to the User model.
    UsersModule,

    // ITN-25: Reuse existing hotel search from HotelsModule.
    HotelsModule,
    // ITN-27 reads my hotel reservations through HotelReservationsService.
    HotelBookingsModule,
    // ITN-27 reads my flight bookings through FLIGHT_BOOKINGS_PORT.
    FlightBookingsModule,

    // Verify tokens using the same secret as the login endpoint.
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
      { name: BudgetEntry.name, schema: BudgetEntrySchema },
      { name: TransportCost.name, schema: TransportCostSchema },
      { name: ItineraryBooking.name, schema: ItineraryBookingSchema },
      { name: ExchangeRate.name, schema: ExchangeRateSchema },
      { name: ITINERARY_COUNTRY_MODEL, schema: RefCountrySchema },
      { name: ITINERARY_CITY_MODEL, schema: RefCitySchema },
      { name: ITINERARY_AIRPORT_MODEL, schema: RefAirportSchema },
    ]),
  ],

  controllers: [
    // Match public routes before parameterized itinerary routes.
    PublicItinerariesController,
    ItinerariesController,
    ItineraryDaysController,
    ActivitiesController,
    ActivityImagesController,
    BudgetEntriesController,
    TransportCostsController,
    BudgetSummaryController,
    // ITN-27. FLIGHT_BOOKINGS_PORT comes from FlightBookingsModule.
    ItineraryBookingsController,

    // ITN-25: Hotel search
    ItineraryHotelsController,

    // ITN-26: Flight integration
    // FLIGHT_SEARCH_PORT is provided by the flight search module.
    // Until then, the route answers 503.
    ItineraryFlightsController,

    // ITN-28: PDF export
    ItineraryPdfController,
  ],

  providers: [
    ItinerariesService,
    ItineraryDaysService,
    ActivitiesService,
    ActivityImageAccessService,
    BudgetEntriesService,
    TransportCostsService,
    ReferenceDataService,
    ItineraryBookingsService,

    // ITN-25
    ItineraryHotelsService,

    // ITN-26
    ItineraryFlightsService,

    // ITN-28
    ItineraryPdfService,

    PublicItinerariesService,
    BudgetSummaryService,
    ExchangeRatesService,
    FxRatesClient,

    // Real network call; tests provide a fake instead.
    { provide: FETCH_FN, useValue: fetch },

    ItineraryCascadeService,
    ImageStorageService,
    ItineraryJwtAuthGuard,
    TravelerOnlyGuard,

    // GEN-10: used by the admin moderation flow.
    ItineraryModerationService,
  ],
  exports: [ItineraryModerationService],
})
export class ItinerariesModule {}
