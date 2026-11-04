import { Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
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
import { PublicSearchQueryDto } from './dto/public-search-query.dto';
import { PublicItinerariesService } from './public-itineraries.service';

/**
 * ITN-20 / ITN-21. Search and view are open to guests, so this controller
 * has NO class-level login guard (unlike ItinerariesController); only clone
 * requires login. It is registered before ItinerariesController so that
 * "public/..." paths are matched here first.
 */
@ApiTags('Public itineraries')
@Controller('api/itineraries')
export class PublicItinerariesController {
  constructor(
    private readonly publicItinerariesService: PublicItinerariesService,
  ) {}

  @Get('public/search')
  @ApiOperation({
    summary: 'Search public itineraries (ITN-21) — no login needed',
    description:
      'q matches the title, a country or a city. Filters: country (code), city (city_id), minDays, maxDays. 10 per page, most recently updated first.',
  })
  @ApiOkResponse({ description: 'A page of public itinerary summaries' })
  @ApiBadRequestResponse({ description: 'Invalid filter or minDays > maxDays' })
  search(@Query() query: PublicSearchQueryDto) {
    return this.publicItinerariesService.search(query);
  }

  @Get('public/:id')
  @ApiOperation({
    summary: 'View a public itinerary read-only (ITN-21) — no login needed',
    description: 'With author, days, activities and budget.',
  })
  @ApiOkResponse({ description: 'The public itinerary' })
  @ApiNotFoundResponse({ description: 'Not found, private or hidden' })
  findPublic(@Param('id', ParseObjectIdPipe) id: string) {
    return this.publicItinerariesService.findPublic(id);
  }

  @Post(':id/clone')
  @UseGuards(ItineraryJwtAuthGuard, TravelerOnlyGuard)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'Clone a public itinerary into a private copy (ITN-21)',
    description:
      'Copies all days, activities (with images), budget entries and transport costs. The copy is private, credits the original author and is independent of the original.',
  })
  @ApiCreatedResponse({ description: 'Your new private itinerary' })
  @ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
  @ApiForbiddenResponse({ description: 'Account suspended or not a traveller' })
  @ApiNotFoundResponse({ description: 'Not found, private or hidden' })
  clone(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.publicItinerariesService.clone(user, id);
  }
}
