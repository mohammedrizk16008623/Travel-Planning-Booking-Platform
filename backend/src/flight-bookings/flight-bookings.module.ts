import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { Airline, AirlineSchema } from '../airlines/schemas/airline.schema';
import { AuthModule } from '../auth/auth.module';
import { FLIGHT_SCHEDULE_BOOKING_READER } from '../flights/flight-schedule-bookings.port';
import { Flight, FlightSchema } from '../flights/schemas/flight.schema';
import { FLIGHT_BOOKINGS_PORT } from '../itineraries/flight-bookings.port';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  RefAirportSchema,
  RefCitySchema,
} from '../itineraries/schemas/reference-data.schema';
import { NotificationsModule } from '../notifications/notifications.module';
import { BookingRefundsService } from '../payments/refunds/booking-refunds.service';
import { RefundsModule } from '../payments/refunds/refunds.module';
import { BookingType } from '../payments/schemas/payment.schema';
import { FlightBookingPayments } from './flight-booking-payments';
import { AirlineFlightBookingsService } from './airline-flight-bookings.service';
import { AirlineFlightsController } from './airline-flights.controller';
import { FlightBookingsController } from './flight-bookings.controller';
import { FlightBookingsService } from './flight-bookings.service';
import { FLIGHT_CATALOG_PORT } from './flight-catalog.port';
import { FlightNotifier } from './flight-notifier';
import { FlightsCatalogAdapter } from './flights-catalog.adapter';
import { FLIGHT_REFUND_PORT } from './flight-bookings.constants';
import { FlightChangeService } from './flight-change.service';
import { MyFlightBookingsService } from './my-flight-bookings.service';
import { SeatSelectionService } from './seat-selection.service';
import {
  FlightBooking,
  FlightBookingSchema,
} from './schemas/flight-booking.schema';
import {
  FlightScheduleBookingsReader,
  ItineraryFlightBookingsReader,
} from './team-ports';

/**
 * Flight bookings: travellers (FLT-19 .. FLT-28) and airline moderators
 * (FLT-06 cancel a flight, FLT-29 a flight's bookings and passenger list).
 *
 * Wired to the team's modules:
 * - flights, airlines, airports: FlightsCatalogAdapter reads them under
 *   FLIGHT_CATALOG_PORT and keeps the cabins' seat counters.
 * - payments (PAY-01): FlightBookingPayments (exported) is the flight half
 *   of the BookingPaymentProvider; the payments adapter delegates
 *   bookingType 'flight' to it.
 * - itineraries (ITN-27): FLIGHT_BOOKINGS_PORT (exported).
 * - flights (schedule changes): FLIGHT_SCHEDULE_BOOKING_READER (exported).
 * - payments, dearer flight change (FLT-27): FlightChangeService (exported)
 *   getChangePayable, getChangeExpirationState and confirmChangePayment,
 *   reached through the payments adapter as bookingType 'flight_change'.
 * - payments (PAY-03): FLIGHT_REFUND_PORT is filled by RefundsModule's
 *   BookingRefundsService, which refunds through Stripe.
 */
@Module({
  imports: [
    // PAY-03: refunds of cancellations and cheaper flight changes.
    RefundsModule,
    // Shared JwtAuthGuard and RolesGuard (and the AuthService they use).
    AuthModule,
    NotificationsModule,
    MongooseModule.forFeature([
      { name: FlightBooking.name, schema: FlightBookingSchema },
      // The team's flight data, read through FlightsCatalogAdapter.
      { name: Flight.name, schema: FlightSchema },
      { name: Airline.name, schema: AirlineSchema },
      { name: ITINERARY_AIRPORT_MODEL, schema: RefAirportSchema },
      { name: ITINERARY_CITY_MODEL, schema: RefCitySchema },
    ]),
  ],
  controllers: [FlightBookingsController, AirlineFlightsController],
  providers: [
    FlightBookingsService,
    FlightNotifier,
    MyFlightBookingsService,
    FlightChangeService,
    SeatSelectionService,
    AirlineFlightBookingsService,
    FlightsCatalogAdapter,
    { provide: FLIGHT_CATALOG_PORT, useExisting: FlightsCatalogAdapter },
    {
      provide: FLIGHT_REFUND_PORT,
      inject: [BookingRefundsService],
      useFactory: (refunds: BookingRefundsService) =>
        refunds.forBookingType(BookingType.FLIGHT),
    },
    FlightBookingPayments,
    { provide: FLIGHT_BOOKINGS_PORT, useClass: ItineraryFlightBookingsReader },
    {
      provide: FLIGHT_SCHEDULE_BOOKING_READER,
      useClass: FlightScheduleBookingsReader,
    },
  ],
  exports: [
    FlightBookingsService,
    // The payments module charges and confirms a dearer change (FLT-27).
    FlightChangeService,
    FlightBookingPayments,
    FLIGHT_BOOKINGS_PORT,
    FLIGHT_SCHEDULE_BOOKING_READER,
  ],
})
export class FlightBookingsModule {}
