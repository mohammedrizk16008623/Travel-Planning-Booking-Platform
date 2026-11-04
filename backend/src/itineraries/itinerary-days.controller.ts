import {
  Body,
  Controller,
  Delete,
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
import { AddDayDto, ReorderDayDto, UpdateDayDto } from './dto/day.dto';
import { ItineraryDaysService } from './itinerary-days.service';

/*
 * `reorder` is declared BEFORE `:dayId`: both are PATCH routes, and Nest
 * matches in declaration order. As a second line of defence `:dayId` goes
 * through ParseObjectIdPipe, so a mix-up would be a 400, never a wrong action.
 *
 * Every route returns the whole updated itinerary, because changing one day
 * renumbers, re-dates and regroups the others.
 */
@ApiTags('Itinerary days')
@ApiCookieAuth(ACCESS_TOKEN_COOKIE)
@ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
@ApiForbiddenResponse({ description: 'Account suspended or not a traveller' })
@ApiNotFoundResponse({ description: 'Itinerary or day not found / not yours' })
@UseGuards(ItineraryJwtAuthGuard, TravelerOnlyGuard)
@Controller('api/itineraries/:id/days')
export class ItineraryDaysController {
  constructor(private readonly daysService: ItineraryDaysService) {}

  @Post()
  @ApiOperation({
    summary: 'Add a day (ITN-05)',
    description:
      'Inserted at `position` (1-based) or at the end. The city must be in one of the itinerary countries. Max 60 days.',
  })
  @ApiCreatedResponse({ description: 'The updated itinerary' })
  @ApiBadRequestResponse({ description: 'Invalid input or unknown city' })
  @ApiConflictResponse({
    description:
      '60 days reached, city outside the countries, or concurrent edit',
  })
  addDay(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: AddDayDto,
  ) {
    return this.daysService.addDay(user, id, dto);
  }

  @Patch('reorder')
  @ApiOperation({
    summary: 'Move a day to a new position (ITN-08)',
    description: 'Days are renumbered and re-dated; city groups recalculated.',
  })
  @ApiOkResponse({ description: 'The updated itinerary' })
  @ApiBadRequestResponse({ description: 'newPosition out of range' })
  @ApiConflictResponse({ description: 'Concurrent edit' })
  reorderDay(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: ReorderDayDto,
  ) {
    return this.daysService.reorderDay(user, id, dto);
  }

  @Patch(':dayId')
  @ApiOperation({ summary: "Edit a day's city or notes (ITN-05)" })
  @ApiOkResponse({ description: 'The updated itinerary' })
  @ApiBadRequestResponse({
    description: 'Invalid input, unknown city, or empty body',
  })
  @ApiConflictResponse({
    description: 'City outside the countries, or concurrent edit',
  })
  updateDay(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('dayId', ParseObjectIdPipe) dayId: string,
    @Body() dto: UpdateDayDto,
  ) {
    return this.daysService.updateDay(user, id, dayId, dto);
  }

  @Delete(':dayId')
  @ApiOperation({
    summary: 'Delete a day (ITN-07)',
    description: 'Remaining days are renumbered and re-dated.',
  })
  @ApiOkResponse({ description: 'The updated itinerary' })
  @ApiConflictResponse({ description: 'Concurrent edit' })
  removeDay(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('dayId', ParseObjectIdPipe) dayId: string,
  ) {
    return this.daysService.removeDay(user, id, dayId);
  }
}
