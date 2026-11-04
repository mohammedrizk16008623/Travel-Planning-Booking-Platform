import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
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
import { ParseObjectIdPipe } from './common/parse-object-id.pipe';
import { CreateItineraryDto } from './dto/create-itinerary.dto';
import { ListItinerariesQueryDto } from './dto/list-itineraries-query.dto';
import { UpdateItineraryDto } from './dto/update-itinerary.dto';
import { ItinerariesService } from './itineraries.service';

/*
 * Route order matters: fixed paths such as `public/search` (ITN-21) and
 * `days/reorder` (ITN-08) must be declared BEFORE the `:id` / `:dayId`
 * routes, otherwise Nest would treat "public" or "reorder" as an id.
 */
@ApiTags('Itineraries')
@ApiCookieAuth(ACCESS_TOKEN_COOKIE)
@ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
@ApiForbiddenResponse({ description: 'Account suspended or not a traveller' })
@UseGuards(ItineraryJwtAuthGuard, TravelerOnlyGuard)
@Controller('api/itineraries')
export class ItinerariesController {
  constructor(private readonly itinerariesService: ItinerariesService) {}

  @Post()
  @ApiOperation({
    summary: 'Create an itinerary (ITN-01)',
    description: 'Created as private. Countries must exist in the seeded list.',
  })
  @ApiCreatedResponse({ description: 'The created itinerary' })
  @ApiBadRequestResponse({
    description: 'Validation failed or unknown country',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateItineraryDto,
  ) {
    return this.itinerariesService.create(user, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'List my itineraries (ITN-03)',
    description: 'Most recently updated first, 10 per page.',
  })
  @ApiOkResponse({ description: 'A page of itinerary summaries' })
  findMine(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListItinerariesQueryDto,
  ) {
    return this.itinerariesService.findMine(user, query);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'View one of my itineraries (ITN-03)',
    description: 'Includes days with derived numbers/dates and city groups.',
  })
  @ApiOkResponse({ description: 'The itinerary details' })
  @ApiNotFoundResponse({ description: 'Not found or not owned by you' })
  findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.itinerariesService.findOneOwned(user, id);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Edit an itinerary or change its visibility (ITN-01, ITN-20)',
    description:
      'Changing startDate shifts every day date. A country cannot be removed while a day uses one of its cities.',
  })
  @ApiOkResponse({ description: 'The updated itinerary' })
  @ApiNotFoundResponse({ description: 'Not found or not owned by you' })
  @ApiConflictResponse({
    description: 'Country still used by a day, or concurrent edit',
  })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateItineraryDto,
  ) {
    return this.itinerariesService.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete an itinerary (ITN-01)',
    description: 'Clones made by other users are not affected.',
  })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'Not found or not owned by you' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.itinerariesService.remove(user, id);
  }
}
