import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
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
import { ItineraryHotelsQueryDto } from './dto/itinerary-hotels-query.dto';
import { ItineraryHotelsService } from './itinerary-hotels.service';

@ApiTags('Itineraries')
@ApiCookieAuth(ACCESS_TOKEN_COOKIE)
@ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
@ApiForbiddenResponse({ description: 'Account suspended or not a traveller' })
@UseGuards(ItineraryJwtAuthGuard, TravelerOnlyGuard)
@Controller('api/itineraries')
export class ItineraryHotelsController {
  constructor(
    private readonly itineraryHotelsService: ItineraryHotelsService,
  ) {}

  @Get(':id/hotels')
  @ApiOperation({
    summary: 'Hotels for a city group of my itinerary (ITN-25)',
    description:
      "Give any day of the group. Uses the group's dates (check-in = first day, check-out = the day after the last day) and the hotel search (HTL-11).",
  })
  @ApiOkResponse({ description: 'The city group and the hotel search result' })
  @ApiBadRequestResponse({
    description: 'Invalid input, or dates rejected by hotel search (e.g. past)',
  })
  @ApiNotFoundResponse({
    description: 'Itinerary or day not found / not yours',
  })
  search(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: ItineraryHotelsQueryDto,
  ) {
    return this.itineraryHotelsService.search(user, id, query);
  }
}
