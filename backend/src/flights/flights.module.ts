import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { FlightBookingsModule } from '../flight-bookings/flight-bookings.module';
import { NotificationsModule } from '../notifications/notifications.module';
import {
  ITINERARY_AIRPORT_MODEL,
  RefAirportSchema,
} from '../itineraries/schemas/reference-data.schema';
import {
  Notification,
  NotificationSchema,
} from '../notifications/schemas/notification.schema';
import { FlightsController } from './flights.controller';
import { FlightsService } from './flights.service';
import { Flight, FlightSchema } from './schemas/flight.schema';

@Module({
  imports: [
    AuthModule,
    // FLIGHT_SCHEDULE_BOOKING_READER: who to notify of a schedule change.
    FlightBookingsModule,
    NotificationsModule,
    MongooseModule.forFeature([
      { name: Flight.name, schema: FlightSchema },
      { name: Notification.name, schema: NotificationSchema },
      { name: ITINERARY_AIRPORT_MODEL, schema: RefAirportSchema },
    ]),
  ],
  controllers: [FlightsController],
  providers: [FlightsService],
  // ITN-26: the itinerary flight search adapter reuses FlightsService.search.
  exports: [FlightsService],
})
export class FlightsModule {}
