import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  ITINERARY_AIRPORT_MODEL,
  RefAirportSchema,
} from '../itineraries/schemas/reference-data.schema';
import { AirportsController } from './airports.controller';
import { AirportsService } from './airports.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ITINERARY_AIRPORT_MODEL, schema: RefAirportSchema },
    ]),
  ],
  controllers: [AirportsController],
  providers: [AirportsService],
})
export class AirportsModule {}
