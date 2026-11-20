import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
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
import { LinkBookingDto } from './dto/link-booking.dto';
import { ItineraryBookingsService } from './itinerary-bookings.service';

@ApiTags('Itineraries')
@ApiCookieAuth(ACCESS_TOKEN_COOKIE)
@ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
@ApiForbiddenResponse({ description: 'Account suspended or not a traveller' })
@UseGuards(ItineraryJwtAuthGuard, TravelerOnlyGuard)
@Controller('api/itineraries')
export class ItineraryBookingsController {
  constructor(
    private readonly itineraryBookingsService: ItineraryBookingsService,
  ) {}

  @Post(':id/bookings')
  @ApiOperation({
    summary: 'Link a confirmed booking to an itinerary day (ITN-27)',
    description:
      'type: hotel | flight. The booking must be mine and Confirmed (or Completed). Its price feeds the budget summary, in the platform currency (EGP) and not converted. Flight bookings answer 503 until the flight bookings module is available.',
  })
  @ApiCreatedResponse({ description: 'The link' })
  @ApiBadRequestResponse({ description: 'Invalid input' })
  @ApiNotFoundResponse({
    description: 'Itinerary, day or booking not found / not mine',
  })
  @ApiConflictResponse({
    description: 'Booking not confirmed, or already linked to this itinerary',
  })
  @ApiServiceUnavailableResponse({
    description: 'Flight bookings are not available yet (FLT-19)',
  })
  link(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: LinkBookingDto,
  ) {
    return this.itineraryBookingsService.link(user, id, dto);
  }
}
