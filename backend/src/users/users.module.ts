import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { AccountActivityModule } from '../account-activity/account-activity.module';
import {
  FlightBooking,
  FlightBookingSchema,
} from '../flight-bookings/schemas/flight-booking.schema';
import {
  HotelBooking,
  HotelBookingSchema,
} from '../hotel-bookings/schemas/hotel-booking.schema';
import { AccountDeactivationService } from './account-deactivation.service';
import { ReferenceDataModule } from '../itineraries/reference-data.module';
import { User, UserSchema } from './schemas/user.schema';
import { UsersService } from './users.service';

@Module({
  imports: [
    ReferenceDataModule,
    AccountActivityModule,
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      // ACC-12: read-only, to block deactivation while bookings are upcoming.
      { name: FlightBooking.name, schema: FlightBookingSchema },
      { name: HotelBooking.name, schema: HotelBookingSchema },
    ]),
  ],
  providers: [UsersService, AccountDeactivationService],
  exports: [MongooseModule, UsersService, AccountDeactivationService],
})
export class UsersModule {}
