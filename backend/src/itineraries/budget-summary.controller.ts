import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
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
import { BudgetSummaryService } from './budget-summary.service';
import { ParseObjectIdPipe } from './common/parse-object-id.pipe';
import { BudgetSummaryQueryDto } from './dto/budget-summary-query.dto';

@ApiTags('Itinerary budgets')
@ApiCookieAuth(ACCESS_TOKEN_COOKIE)
@ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
@ApiForbiddenResponse({ description: 'Account suspended or not a traveller' })
@UseGuards(ItineraryJwtAuthGuard, TravelerOnlyGuard)
@Controller('api/itineraries')
export class BudgetSummaryController {
  constructor(private readonly budgetSummaryService: BudgetSummaryService) {}

  @Get(':id/budget-summary')
  @ApiOperation({
    summary: 'Budget totals in one currency (ITN-14, ITN-18, ITN-09)',
    description:
      'Totals by category (food, accommodation, in_city_transport, activities, intercity_transport), by day and by city group, converted with exchange rates fetched once per day and cached. Shows the rate date; stale: true means the API was unavailable and older cached rates were used.',
  })
  @ApiOkResponse({ description: 'The budget summary' })
  @ApiBadRequestResponse({ description: 'Unsupported currency' })
  @ApiNotFoundResponse({ description: 'Itinerary not found / not yours' })
  @ApiServiceUnavailableResponse({
    description: 'No exchange rates available (API down and nothing cached)',
  })
  getSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: BudgetSummaryQueryDto,
  ) {
    return this.budgetSummaryService.getSummary(user, id, query.currency);
  }
}
