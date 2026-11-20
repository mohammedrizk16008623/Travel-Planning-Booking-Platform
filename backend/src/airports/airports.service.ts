import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ITINERARY_AIRPORT_MODEL } from '../itineraries/schemas/reference-data.schema';
import type { RefAirport } from '../itineraries/schemas/reference-data.schema';
import type { AirportResponseDto } from './dto/airport-response.dto';

@Injectable()
export class AirportsService {
  constructor(
    @InjectModel(ITINERARY_AIRPORT_MODEL)
    private readonly airports: Model<RefAirport>,
  ) {}

  async list(): Promise<AirportResponseDto[]> {
    const airports = await this.airports
      .find()
      .select('iata_code name city_id country_code time_zone -_id')
      .sort({ iata_code: 1 })
      .lean()
      .exec();

    return airports.map((airport) => ({
      iata: airport.iata_code,
      name: airport.name,
      cityId: airport.city_id,
      countryCode: airport.country_code,
      timeZone: airport.time_zone,
    }));
  }
}
