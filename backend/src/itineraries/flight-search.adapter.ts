import { BadRequestException, Injectable } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { SearchFlightsQueryDto } from '../flights/dto/search-flights-query.dto';
import { FlightsService } from '../flights/flights.service';
import type {
  ItineraryFlightSearchPort,
  ItineraryFlightSearchRequest,
} from './flight-search.port';

/**
 * ITN-26 "reuses FLT-11 and FLT-12": connects FLIGHT_SEARCH_PORT to the
 * flights module's own search (FlightsService.search), unchanged.
 *
 * The itinerary's destination city can have several airports, while the
 * flight search takes one arrival airport, so it is called once per
 * destination airport. Each call goes through the flight search's own query
 * DTO and its own validation first, so every FLT-11/FLT-12 rule (IATA codes,
 * dates, passenger types, cabin, paging) applies exactly as on
 * GET /api/flights/search. Errors from the flight search (e.g. a past date,
 * more infants than adults) are passed on unchanged.
 */
@Injectable()
export class FlightSearchAdapter implements ItineraryFlightSearchPort {
  constructor(private readonly flights: FlightsService) {}

  async search(request: ItineraryFlightSearchRequest) {
    const results: { arrivalAirport: string; search: unknown }[] = [];
    for (const arrivalAirport of request.destinationAirports) {
      const query = plainToInstance(SearchFlightsQueryDto, {
        departureAirport: request.originAirport,
        arrivalAirport,
        departureDate: request.departureDate,
        ...(request.returnDate !== null && { returnDate: request.returnDate }),
        adults: request.passengers.adults,
        children: request.passengers.children,
        infants: request.passengers.infants,
        ...(request.cabin !== null && { cabinClass: request.cabin }),
        page: request.page,
        ...(request.returnDate !== null && { returnPage: request.returnPage }),
      });
      await assertValid(query);
      results.push({
        arrivalAirport,
        search: await this.flights.search(query),
      });
    }
    return { results };
  }
}

/** The flight search's own DTO rules, as its ValidationPipe would apply them. */
async function assertValid(query: SearchFlightsQueryDto): Promise<void> {
  const errors = await validate(query, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  if (errors.length > 0) {
    throw new BadRequestException(
      errors.flatMap((error) => Object.values(error.constraints ?? {})),
    );
  }
}
