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
import { ParseObjectIdPipe } from './common/parse-object-id.pipe';
import {
  CreateTransportCostDto,
  UpdateTransportCostDto,
} from './dto/budget.dto';
import { TransportCostsService } from './transport-costs.service';

/** ITN-16: intercity transport costs. */
@ApiTags('Itinerary budgets')
@ApiCookieAuth(ACCESS_TOKEN_COOKIE)
@ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
@ApiForbiddenResponse({ description: 'Account suspended or not a traveller' })
@UseGuards(ItineraryJwtAuthGuard, TravelerOnlyGuard)
@Controller('api')
export class TransportCostsController {
  constructor(private readonly transportCostsService: TransportCostsService) {}

  @Post('itineraries/:id/transport-costs')
  @ApiOperation({
    summary: 'Add an intercity transport cost (ITN-16)',
    description:
      'mode: flight | train | bus | car | ferry | other. Cities from the seeded list and different from each other; dayId is the day of travel.',
  })
  @ApiCreatedResponse({ description: 'The created transport cost' })
  @ApiBadRequestResponse({
    description: 'Invalid input, unknown city, same city twice, or currency',
  })
  @ApiNotFoundResponse({
    description: 'Itinerary or day not found / not yours',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: CreateTransportCostDto,
  ) {
    return this.transportCostsService.create(user, id, dto);
  }

  @Patch('transport-costs/:id')
  @ApiOperation({
    summary: 'Edit a transport cost (ITN-16)',
    description: 'A new dayId must be a day of the same itinerary.',
  })
  @ApiOkResponse({ description: 'The updated transport cost' })
  @ApiBadRequestResponse({ description: 'Invalid input or empty body' })
  @ApiNotFoundResponse({ description: 'Transport cost or day not found' })
  @ApiConflictResponse({ description: 'Concurrent edit' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateTransportCostDto,
  ) {
    return this.transportCostsService.update(user, id, dto);
  }

  @Delete('transport-costs/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a transport cost (ITN-16)' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'Transport cost not found / not yours' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.transportCostsService.remove(user, id);
  }
}
