import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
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
import { BudgetEntriesService } from './budget-entries.service';
import { ParseObjectIdPipe } from './common/parse-object-id.pipe';
import { CreateBudgetEntryDto, UpdateBudgetEntryDto } from './dto/budget.dto';

/** ITN-14: daily budget entries. */
@ApiTags('Itinerary budgets')
@ApiCookieAuth(ACCESS_TOKEN_COOKIE)
@ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
@ApiForbiddenResponse({ description: 'Account suspended or not a traveller' })
@UseGuards(ItineraryJwtAuthGuard, TravelerOnlyGuard)
@Controller('api')
export class BudgetEntriesController {
  constructor(private readonly budgetEntriesService: BudgetEntriesService) {}

  @Post('itineraries/:id/days/:dayId/budgets')
  @ApiOperation({
    summary: 'Add a budget entry to a day (ITN-14)',
    description:
      'category: food | accommodation | in_city_transport | activities. amount >= 0 (max 2 decimals) in a supported currency.',
  })
  @ApiCreatedResponse({ description: 'The created budget entry' })
  @ApiBadRequestResponse({ description: 'Invalid input or currency' })
  @ApiNotFoundResponse({
    description: 'Itinerary or day not found / not yours',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('dayId', ParseObjectIdPipe) dayId: string,
    @Body() dto: CreateBudgetEntryDto,
  ) {
    return this.budgetEntriesService.create(user, id, dayId, dto);
  }

  @Patch('budgets/:id')
  @ApiOperation({ summary: 'Edit a budget entry (ITN-14)' })
  @ApiOkResponse({ description: 'The updated budget entry' })
  @ApiBadRequestResponse({ description: 'Invalid input or empty body' })
  @ApiNotFoundResponse({ description: 'Budget entry not found / not yours' })
  @ApiConflictResponse({ description: 'Concurrent edit' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateBudgetEntryDto,
  ) {
    return this.budgetEntriesService.update(user, id, dto);
  }

  @Delete('budgets/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a budget entry (ITN-14)' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'Budget entry not found / not yours' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.budgetEntriesService.remove(user, id);
  }
}
