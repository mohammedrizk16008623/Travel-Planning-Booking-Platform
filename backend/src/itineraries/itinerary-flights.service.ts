import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';

import { AuthenticatedUser } from './auth/authenticated-user';
import { ItineraryFlightsQueryDto } from './dto/itinerary-flights-query.dto';
import { FLIGHT_SEARCH_PORT } from './flight-search.port';
import type {
  ItineraryFlightSearchPort,
  ItineraryFlightSearchRequest,
} from './flight-search.port';
import { ItinerariesService } from './itineraries.service';
import { buildDays } from './itinerary-view';
import { ReferenceDataService } from './reference-data.service';

/**
 * ITN-26: flights from a chosen origin airport to any airport in the city of
 * the itinerary's first day, REUSING the flight search (FLT-11/FLT-12)
 * through FLIGHT_SEARCH_PORT. This only works out what to search for:
 *   destination = all airports in day 1's city
 *   departure   = query.departureDate, else day 1's date
 *   return      = one-way: none; round trip: query.returnDate, else the
 *                 last day's date
 * Flight rules (seats, passenger types, cabin, past dates) belong to the
 * flight search and are passed through unchanged.
 */
@Injectable()
export class ItineraryFlightsService {
  constructor(
    private readonly itinerariesService: ItinerariesService,
    private readonly referenceData: ReferenceDataService,
    @Optional()
    @Inject(FLIGHT_SEARCH_PORT)
    private readonly flightSearch?: ItineraryFlightSearchPort,
  ) {}

  async search(
    user: AuthenticatedUser,
    itineraryId: string,
    query: ItineraryFlightsQueryDto,
  ) {
    // 1. Mine only (missing or not mine -> 404).
    const itinerary = await this.itinerariesService.getOwnedOrThrow(
      user,
      itineraryId,
    );

    // 2. Need at least one day to know where and when.
    const days = buildDays(itinerary);
    if (days.length === 0) {
      throw new ConflictException(
        'Add at least one day before searching flights',
      );
    }
    const firstDay = days[0];
    const lastDay = days[days.length - 1];

    // 3-4. Destination: every airport in the city of day 1.
    const destinationAirports = await this.referenceData.airportsInCity(
      firstDay.cityId,
    );
    if (destinationAirports.length === 0) {
      throw new NotFoundException(
        `No airport is listed for ${firstDay.cityId}`,
      );
    }

    // 5. Origin: a seeded airport outside the destination city.
    const origin = await this.referenceData.findAirport(query.origin);
    if (!origin) {
      throw new BadRequestException(`Unknown airport: ${query.origin}`);
    }
    if (destinationAirports.some((airport) => airport.iata === origin.iata)) {
      throw new BadRequestException(
        'Origin is already in the destination city',
      );
    }

    // 6. Dates (past dates are the flight search's rule, not checked here).
    const departureDate = query.departureDate ?? firstDay.date;
    const returnDate =
      query.tripType === 'one-way' ? null : (query.returnDate ?? lastDay.date);
    if (returnDate !== null && returnDate < departureDate) {
      throw new BadRequestException(
        'returnDate cannot be before departureDate',
      );
    }

    const passengers = {
      adults: query.adults,
      children: query.children,
      infants: query.infants,
    };
    const cabin = query.cabin ?? null;

    // 7. Everything above already ran, so validation and ownership errors
    // work today, before the flight search exists.
    if (!this.flightSearch) {
      throw new ServiceUnavailableException(
        'Flight search is not available yet (FLT-11)',
      );
    }

    // 8. One call to the flight search, result passed through unchanged.
    const request: ItineraryFlightSearchRequest = {
      originAirport: origin.iata,
      destinationAirports: destinationAirports.map((airport) => airport.iata),
      departureDate,
      returnDate,
      passengers,
      cabin,
      page: query.page,
      returnPage: query.returnPage,
    };
    const flights = await this.flightSearch.search(request);

    return {
      searchContext: {
        cityId: firstDay.cityId,
        tripType: query.tripType,
        originAirport: { iata: origin.iata, name: origin.name },
        destinationAirports: destinationAirports.map((airport) => ({
          iata: airport.iata,
          name: airport.name,
        })),
        departureDate,
        returnDate,
        passengers,
        cabin,
      },
      flights,
    };
  }
}
