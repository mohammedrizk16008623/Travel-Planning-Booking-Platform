import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
  RefAirport,
  RefCity,
  RefCountry,
} from './schemas/reference-data.schema';

/** An airport as itineraries use it (ITN-26). */
export interface AirportInfo {
  iata: string;
  name: string;
  cityId: string;
}

/** A seeded country, as the itinerary forms list it. */
export interface CountryOption {
  code: string;
  name: string;
  currency: string;
}

/** A seeded city, as the itinerary forms list it. */
export interface CityOption {
  id: string;
  name: string;
  countryCode: string;
}

/**
 * Read-only checks against the seeded reference data (GEN-12), shared by the
 * activity, budget and transport-cost services.
 */
@Injectable()
export class ReferenceDataService {
  constructor(
    @InjectModel(ITINERARY_COUNTRY_MODEL)
    private readonly countryModel: Model<RefCountry>,
    @InjectModel(ITINERARY_CITY_MODEL)
    private readonly cityModel: Model<RefCity>,
    @InjectModel(ITINERARY_AIRPORT_MODEL)
    private readonly airportModel: Model<RefAirport>,
  ) {}

  /** Every seeded country, by name, for the itinerary country picker (ITN-01). */
  async listCountries(): Promise<CountryOption[]> {
    const countries = await this.countryModel
      .find()
      .select('code name currency')
      .sort({ name: 1 })
      .lean()
      .exec();
    return countries.map(({ code, name, currency }) => ({
      code,
      name,
      currency,
    }));
  }

  /**
   * The seeded cities, by name, for the day city picker (ITN-05). With
   * `countryCode`, only the cities of that country.
   */
  async listCities(countryCode?: string): Promise<CityOption[]> {
    const cities = await this.cityModel
      .find(countryCode ? { country_code: countryCode.toUpperCase() } : {})
      .select('city_id name country_code')
      .sort({ name: 1 })
      .lean()
      .exec();
    return cities.map((city) => ({
      id: city.city_id,
      name: city.name,
      countryCode: city.country_code,
    }));
  }

  /** The supported currencies are the currency codes in Countries.csv. */
  async supportedCurrencies(): Promise<string[]> {
    const currencies = await this.countryModel.distinct('currency').exec();
    return currencies.map(String).sort();
  }

  async assertSupportedCurrency(currency: string): Promise<void> {
    const supported = await this.supportedCurrencies();
    if (!supported.includes(currency)) {
      throw new BadRequestException(
        `Unsupported currency: ${currency}. Supported: ${supported.join(', ')}`,
      );
    }
  }

  /** Throws 400 listing every city id that is not in the seeded list. */
  async assertCitiesExist(cityIds: string[]): Promise<void> {
    const unique = [...new Set(cityIds)];
    const found = await this.cityModel
      .find({ city_id: { $in: unique } })
      .select('city_id')
      .lean()
      .exec();
    const known = new Set(found.map((city) => city.city_id));
    const unknown = unique.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw new BadRequestException(`Unknown city: ${unknown.join(', ')}`);
    }
  }

  /** Display names for city ids and country codes (e.g. for the PDF). */
  async namesFor(
    cityIds: string[],
    countryCodes: string[],
  ): Promise<{ cities: Map<string, string>; countries: Map<string, string> }> {
    const [cities, countries] = await Promise.all([
      this.cityModel
        .find({ city_id: { $in: [...new Set(cityIds)] } })
        .select('city_id name')
        .lean()
        .exec(),
      this.countryModel
        .find({ code: { $in: [...new Set(countryCodes)] } })
        .select('code name')
        .lean()
        .exec(),
    ]);
    return {
      cities: new Map(cities.map((city) => [city.city_id, city.name])),
      countries: new Map(countries.map((c) => [c.code, c.name])),
    };
  }

  /**
   * ITN-21 keyword search: itineraries store country CODES and city IDS, so
   * a keyword like "par" is first turned into the countries and cities whose
   * name contains it (case-insensitive). A 2-letter keyword also matches a
   * country code exactly ("fr" -> FR).
   */
  async findLocationsMatching(
    keyword: string,
  ): Promise<{ countryCodes: string[]; cityIds: string[] }> {
    const pattern = containsPattern(keyword);
    const [countries, cities] = await Promise.all([
      this.countryModel
        .find({
          $or: [{ name: pattern }, { code: keyword.toUpperCase() }],
        })
        .select('code')
        .lean()
        .exec(),
      this.cityModel.find({ name: pattern }).select('city_id').lean().exec(),
    ]);
    return {
      countryCodes: countries.map((country) => country.code),
      cityIds: cities.map((city) => city.city_id),
    };
  }

  /** ITN-26: every seeded airport in a city (read-only). */
  async airportsInCity(cityId: string): Promise<AirportInfo[]> {
    // The official airports sheet does not always use the same case as the
    // cities sheet (LXR has city_id "Luxor", the city is "luxor"), so the
    // city is matched without regard to case.
    const airports = await this.airportModel
      .find({ city_id: cityId })
      .collation({ locale: 'en', strength: 2 })
      .select('iata_code name city_id')
      .sort({ iata_code: 1 })
      .lean()
      .exec();
    return airports.map(toAirportInfo);
  }

  /** ITN-26: one seeded airport by IATA code (case-insensitive), or null. */
  async findAirport(iata: string): Promise<AirportInfo | null> {
    const airport = await this.airportModel
      .findOne({ iata_code: iata.trim().toUpperCase() })
      .select('iata_code name city_id')
      .lean()
      .exec();
    return airport ? toAirportInfo(airport) : null;
  }
}

function toAirportInfo(airport: {
  iata_code: string;
  name: string;
  city_id: string;
}): AirportInfo {
  return {
    iata: airport.iata_code,
    name: airport.name,
    cityId: airport.city_id,
  };
}

/**
 * Case-insensitive "contains" pattern for user input. Every special
 * character is escaped, so input like ".*" or "(((" is matched literally:
 * it can neither match everything nor make the database do expensive work.
 */
export function containsPattern(text: string): RegExp {
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}
