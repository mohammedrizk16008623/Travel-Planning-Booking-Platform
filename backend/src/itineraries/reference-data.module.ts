import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ReferenceDataController } from './reference-data.controller';
import { ReferenceDataService } from './reference-data.service';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
  RefAirportSchema,
  RefCitySchema,
  RefCountrySchema,
} from './schemas/reference-data.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ITINERARY_COUNTRY_MODEL, schema: RefCountrySchema },
      { name: ITINERARY_CITY_MODEL, schema: RefCitySchema },
      { name: ITINERARY_AIRPORT_MODEL, schema: RefAirportSchema },
    ]),
  ],
  controllers: [ReferenceDataController],
  providers: [ReferenceDataService],
  exports: [ReferenceDataService, MongooseModule],
})
export class ReferenceDataModule {}
