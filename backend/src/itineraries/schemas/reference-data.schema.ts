import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

/**
 * Read-only views of the seeded reference collections (GEN-12).
 *
 * The data is written only by backend/scripts/seed-reference-data.cjs. This
 * module never writes to these collections. Model names are prefixed so they
 * cannot clash with models other modules may register for the same
 * collections.
 */

export const ITINERARY_COUNTRY_MODEL = 'ItineraryRefCountry';
export const ITINERARY_CITY_MODEL = 'ItineraryRefCity';
export const ITINERARY_AIRPORT_MODEL = 'ItineraryRefAirport';

@Schema({ collection: 'countries', versionKey: false })
export class RefCountry {
  @Prop() code!: string;
  @Prop() name!: string;
  @Prop() currency!: string;
}

export const RefCountrySchema = SchemaFactory.createForClass(RefCountry);

@Schema({ collection: 'cities', versionKey: false })
export class RefCity {
  @Prop() city_id!: string;
  @Prop() name!: string;
  @Prop() country_code!: string;
}

export const RefCitySchema = SchemaFactory.createForClass(RefCity);

/** ITN-26: seeded airports (Airports.csv), read-only. */
@Schema({ collection: 'airports', versionKey: false })
export class RefAirport {
  @Prop() iata_code!: string;
  @Prop() name!: string;
  @Prop() city_id!: string;
  @Prop() country_code!: string;
  @Prop() time_zone!: string;
}

export const RefAirportSchema = SchemaFactory.createForClass(RefAirport);
