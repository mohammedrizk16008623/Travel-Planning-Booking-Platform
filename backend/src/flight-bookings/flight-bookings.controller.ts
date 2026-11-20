import {
  Body,
  Controller,
  Get,
  HttpCode,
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
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ParseObjectIdPipe } from '../itineraries/common/parse-object-id.pipe';
import { UserRole } from '../users/schemas/user.schema';
import { ChangeFlightDto } from './dto/change-flight.dto';
import { CreateFlightHoldDto } from './dto/create-flight-hold.dto';
import { ListFlightBookingsQueryDto } from './dto/list-flight-bookings-query.dto';
import { SubmitFlightBookingDto } from './dto/submit-flight-booking.dto';
import { CurrentUserId } from './current-user-id.decorator';
import { HOLD_MINUTES } from './flight-bookings.constants';
import { FlightBookingsService } from './flight-bookings.service';
import { FlightChangeService } from './flight-change.service';
import { MyFlightBookingsService } from './my-flight-bookings.service';

/*
 * Booking flights belongs to the "Registered User" actor; admins and
 * moderators get 403. Fixed paths are declared before ':id'.
 */
@ApiTags('Flight bookings')
@ApiCookieAuth('access_token')
@ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
@ApiForbiddenResponse({
  description: 'Not a registered traveller',
})
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.USER)
@Controller('api/flight-bookings')
export class FlightBookingsController {
  constructor(
    private readonly bookings: FlightBookingsService,
    private readonly myBookings: MyFlightBookingsService,
    private readonly flightChanges: FlightChangeService,
  ) {}

  @Post('hold')
  @ApiOperation({
    summary: `Hold seats on one flight or a round trip for ${HOLD_MINUTES} minutes (FLT-22)`,
    description:
      'Creates one Pending Payment booking holding seats on every selected flight, or nothing at all if any flight lacks seats. Concurrent holds can never take more seats than the cabin has. Infants take no seat. The response shows the fares and the airline policies to accept.',
  })
  @ApiCreatedResponse({ description: 'The held booking' })
  @ApiBadRequestResponse({
    description:
      'Invalid body, too many passengers, more infants than adults, wrong return route, missing cabin, flight departs too soon',
  })
  @ApiNotFoundResponse({ description: 'Flight not found' })
  @ApiConflictResponse({
    description: 'Not enough seats left, or the flight cannot be booked',
  })
  @ApiServiceUnavailableResponse({
    description: 'The flights module is not connected yet',
  })
  hold(@CurrentUserId() userId: string, @Body() dto: CreateFlightHoldDto) {
    return this.bookings.createHold(userId, dto);
  }

  @Post()
  @ApiOperation({
    summary:
      'Add passenger and baggage details to a held booking (FLT-19, FLT-21)',
    description:
      'Checks every passenger against the held counts and their age on the day of travel, requires passports across borders, prices the extra bags, records acceptance of the airline policies, and returns the booking summary with the amount to pay. Can be sent again while the hold is active.',
  })
  @ApiCreatedResponse({ description: 'The booking summary, ready for payment' })
  @ApiBadRequestResponse({
    description:
      'Invalid details, counts do not match the hold, wrong passenger type for the age, passport missing or expiring, too many bags, policies not accepted',
  })
  @ApiNotFoundResponse({ description: 'No such booking of mine' })
  @ApiConflictResponse({ description: 'The hold expired or was paid' })
  submit(@CurrentUserId() userId: string, @Body() dto: SubmitFlightBookingDto) {
    return this.bookings.submitDetails(userId, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'My flight bookings, by group (FLT-25, GEN-05)',
    description:
      '10 per page. Groups: upcoming (Confirmed), pending (awaiting payment), past (Completed), cancelled. The response includes the count of every group.',
  })
  @ApiOkResponse({ description: '{ group, items, counts, meta }' })
  @ApiBadRequestResponse({ description: 'Invalid group or page' })
  list(
    @CurrentUserId() userId: string,
    @Query() query: ListFlightBookingsQueryDto,
  ) {
    return this.myBookings.listMine(userId, query);
  }

  @Get(':id/e-ticket')
  @ApiOperation({
    summary: 'E-ticket of a paid booking (FLT-23)',
    description:
      'Booking reference, one ticket number per passenger, flights with local airport times, baggage allowance.',
  })
  @ApiOkResponse({ description: 'The e-ticket' })
  @ApiBadRequestResponse({ description: 'Invalid id format' })
  @ApiNotFoundResponse({ description: 'No such booking of mine' })
  @ApiConflictResponse({ description: 'The booking is not paid' })
  eTicket(
    @CurrentUserId() userId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.myBookings.eTicket(userId, id);
  }

  @Get(':id/cancellation-preview')
  @ApiOperation({
    summary: 'Refund I would get if I cancelled now (FLT-26)',
    description:
      'Lets the client show the refund and ask for confirmation before the destructive cancel call.',
  })
  @ApiOkResponse({ description: 'Refund breakdown per flight' })
  @ApiBadRequestResponse({ description: 'Not cancellable' })
  @ApiNotFoundResponse({ description: 'No such booking of mine' })
  previewCancellation(
    @CurrentUserId() userId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.myBookings.previewCancellation(userId, id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One of my flight bookings (FLT-25)' })
  @ApiOkResponse({ description: 'The booking with flights, passengers, price' })
  @ApiBadRequestResponse({ description: 'Invalid id format' })
  @ApiNotFoundResponse({ description: 'No such booking of mine' })
  get(
    @CurrentUserId() userId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.myBookings.getMine(userId, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Cancel a Confirmed booking before departure (FLT-26)',
    description:
      'The outbound flight’s accepted cancellation tiers determine the refund on the entire booking. The seats are released and the user is notified.',
  })
  @ApiOkResponse({ description: 'The cancelled booking with its refund' })
  @ApiBadRequestResponse({
    description: 'Not Confirmed, or the first flight has departed',
  })
  @ApiNotFoundResponse({ description: 'No such booking of mine' })
  @ApiConflictResponse({ description: 'Cancelled concurrently' })
  cancel(
    @CurrentUserId() userId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.myBookings.cancel(userId, id);
  }

  @Patch(':id/change-flight')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Change a flight of a Confirmed booking (FLT-27)',
    description: `Moves the outbound or return flight to another flight of the same airline between the same airports (any cabin; defaults to the current one), for the same passengers and extra bags. Price difference = new fares and bags minus what was paid for the old flight; there is no change fee. Cheaper or equal: applied at once and the difference is refunded (result "changed"). Dearer: the new seats are held for ${HOLD_MINUTES} minutes and the change is applied when the payments module confirms the difference (result "awaiting_payment"); the booking keeps its current flight until then. Booking reference and ticket numbers stay the same; the user is notified.`,
  })
  @ApiOkResponse({
    description:
      '{ result: "changed" | "awaiting_payment", amountDue, refundAmount, currency, expiresAt, booking }',
  })
  @ApiBadRequestResponse({
    description:
      'Not Confirmed, no such leg, departs too soon, different airline / airports / currency, same flight, or a passenger no longer fits (age type, passport, bag limit)',
  })
  @ApiNotFoundResponse({
    description: 'No such booking of mine, or no such flight',
  })
  @ApiConflictResponse({
    description:
      'Not enough seats on the new flight, flight not bookable, or the booking changed meanwhile',
  })
  @ApiServiceUnavailableResponse({
    description: 'The flights module is not connected yet',
  })
  changeFlight(
    @CurrentUserId() userId: string,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: ChangeFlightDto,
  ) {
    return this.flightChanges.changeFlight(userId, id, dto);
  }
}
