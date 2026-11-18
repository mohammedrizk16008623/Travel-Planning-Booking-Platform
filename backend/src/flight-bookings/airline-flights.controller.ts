import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';

import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ParseObjectIdPipe } from '../itineraries/common/parse-object-id.pipe';
import { UserRole } from '../users/schemas/user.schema';
import { AirlineFlightBookingsService } from './airline-flight-bookings.service';
import { CancelFlightDto } from './dto/cancel-flight.dto';
import { ListFlightBookingsForAirlineQueryDto } from './dto/list-flight-bookings-for-airline-query.dto';
import { CurrentUserId } from './current-user-id.decorator';

/*
 * Airline moderator routes on a flight's bookings. They live under
 * /api/flights next to the flights module's own routes (Nest allows several
 * controllers on one prefix; these paths do not overlap with FLT-01..09).
 */
@ApiTags('Flight bookings (airline)')
@ApiCookieAuth('access_token')
@ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
@ApiForbiddenResponse({
  description:
    'Not an airline moderator, or the flight belongs to another airline',
})
@ApiNotFoundResponse({ description: 'Flight not found' })
@ApiServiceUnavailableResponse({
  description: 'The flights module is not connected yet',
})
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.AIRLINE_MODERATOR)
@Controller('api/flights')
export class AirlineFlightsController {
  constructor(private readonly airline: AirlineFlightBookingsService) {}

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Cancel a flight of my airline (FLT-06)',
    description:
      'Marks the flight Cancelled, releases every seat hold on it, cancels every Confirmed booking with a full refund of the flights not yet flown, and notifies every affected traveller in-app. Calling it again finishes any booking a failed call left behind.',
  })
  @ApiOkResponse({
    description: 'Summary: bookings cancelled, holds released, total refunded',
  })
  @ApiBadRequestResponse({
    description: 'Invalid id or body, or the flight has already departed',
  })
  cancelFlight(
    @CurrentUserId() userId: string,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: CancelFlightDto,
  ) {
    return this.airline.cancelFlight(userId, id, dto);
  }

  @Get(':id/bookings')
  @ApiOperation({
    summary: 'Bookings on a flight of my airline (FLT-29)',
    description:
      'Newest first, 10 per page (GEN-05), with seats taken and left per cabin. Expired holds are hidden unless asked for with ?status=Expired.',
  })
  @ApiOkResponse({ description: '{ flight, seats, items, meta }' })
  @ApiBadRequestResponse({ description: 'Invalid id, status or page' })
  listBookings(
    @CurrentUserId() userId: string,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: ListFlightBookingsForAirlineQueryDto,
  ) {
    return this.airline.listFlightBookings(userId, id, query);
  }

  @Get(':id/passengers/export')
  @ApiOperation({
    summary: 'Download the passenger list of a flight as CSV (FLT-29)',
    description:
      'Every ticketed passenger (Confirmed or Completed bookings), sorted by name, with ticket number, passport and bags.',
  })
  @ApiProduces('text/csv')
  @ApiOkResponse({ description: 'CSV file (UTF-8)' })
  @ApiBadRequestResponse({ description: 'Invalid id' })
  async exportPassengers(
    @CurrentUserId() userId: string,
    @Param('id', ParseObjectIdPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.airline.exportPassengers(userId, id);
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${file.filename}"`,
      'Cache-Control': 'no-store',
    });
    return file.csv;
  }
}
