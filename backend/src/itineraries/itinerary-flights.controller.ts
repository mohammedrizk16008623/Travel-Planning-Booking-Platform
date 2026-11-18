import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import type { AuthenticatedUser } from './auth/authenticated-user';
import { CurrentUser } from './auth/current-user.decorator';
import {
  ACCESS_TOKEN_COOKIE,
  ItineraryJwtAuthGuard,
} from './auth/jwt-auth.guard';
import { TravelerOnlyGuard } from './auth/traveler-only.guard';
import { ParseObjectIdPipe } from './common/parse-object-id.pipe';
import { ItineraryFlightsQueryDto } from './dto/itinerary-flights-query.dto';
import { ItineraryFlightsService } from './itinerary-flights.service';

@ApiTags('Itineraries')
@ApiCookieAuth(ACCESS_TOKEN_COOKIE)
@ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
@ApiForbiddenResponse({ description: 'Account suspended or not a traveller' })
@UseGuards(ItineraryJwtAuthGuard, TravelerOnlyGuard)
@Controller('api/itineraries')
export class ItineraryFlightsController {
  constructor(
    private readonly itineraryFlightsService: ItineraryFlightsService,
  ) {}

  @Get(':id/flights')
  @ApiOperation({
    summary: 'Flights to the first city of my itinerary (ITN-26)',
    description:
      "From a chosen origin airport to any airport in the city of day 1. Departure defaults to the start date, return (round trip) to the last day's date. Uses the flight search (FLT-11/FLT-12); until it is available the route answers 503 after validating the request.",
  })
  @ApiOkResponse({ description: 'The search context and the flight results' })
  @ApiBadRequestResponse({
    description:
      'Invalid input, unknown origin, origin in the destination city, or return before departure',
  })
  @ApiNotFoundResponse({
    description: 'Itinerary not found / not yours, or no airport in the city',
  })
  @ApiConflictResponse({ description: 'The itinerary has no days yet' })
  @ApiServiceUnavailableResponse({
    description: 'Flight search is not available yet (FLT-11)',
  })
  search(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: ItineraryFlightsQueryDto,
  ) {
    return this.itineraryFlightsService.search(user, id, query);
  }
}
