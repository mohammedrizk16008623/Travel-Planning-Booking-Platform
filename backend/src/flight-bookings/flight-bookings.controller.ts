import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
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
  ApiProduces,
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
import { SeatMapQueryDto, SelectSeatsDto } from './dto/select-seats.dto';
import { SubmitFlightBookingDto } from './dto/submit-flight-booking.dto';
import { CurrentUserId } from './current-user-id.decorator';
import { HOLD_MINUTES } from './flight-bookings.constants';
import { FlightBookingsService } from './flight-bookings.service';
import { FlightChangeService } from './flight-change.service';
import { MyFlightBookingsService } from './my-flight-bookings.service';
import { renderFlightTicket } from './render-flight-ticket';
import { SeatSelectionService } from './seat-selection.service';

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
    private readonly seatSelection: SeatSelectionService,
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

  @Get(':id/confirmation')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Show the status of my flight booking (FLT-23)' })
  @ApiOkResponse({ description: 'The status and ticket details once paid' })
  @ApiBadRequestResponse({ description: 'Invalid id format' })
  @ApiNotFoundResponse({ description: 'No such booking of mine' })
  confirmation(
    @CurrentUserId() userId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.myBookings.confirmation(userId, id);
  }

  @Get(':id/e-ticket')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'Download the e-ticket for a paid booking (FLT-23)',
    description:
      'Booking reference, one ticket number per passenger, flights with local airport times, baggage allowance.',
  })
  @ApiProduces('application/pdf')
  @ApiOkResponse({
    description: 'E-ticket PDF attachment',
    schema: { type: 'string', format: 'binary' },
  })
  @ApiBadRequestResponse({ description: 'Invalid id format' })
  @ApiNotFoundResponse({ description: 'No such booking of mine' })
  @ApiConflictResponse({ description: 'The booking is not paid' })
  async eTicket(
    @CurrentUserId() userId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    const ticket = await this.myBookings.eTicket(userId, id);
    const reference =
      ticket.bookingReference?.replace(/[^A-Z0-9-]/gi, '') || id;
    const pdf = await renderFlightTicket(ticket);
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `attachment; filename="e-ticket-${reference}.pdf"`,
      length: pdf.length,
    });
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

  @Get(':id/seats')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'Seat map of one flight of my booking (FLT-28)',
    description:
      'Every seat of the booked cabin, row by row, as free, taken (another booking) or mine (with the passenger index), plus the current seat of each passenger. canSelect says whether seats can be picked now.',
  })
  @ApiOkResponse({
    description:
      '{ leg, flightNumber, cabinClass, canSelect, reason, seatLetters, seatsFree, rows: [{ row, seats: [{ seat, status, passengerIndex }] }], passengers }',
  })
  @ApiBadRequestResponse({
    description: 'Invalid id or leg, or a one-way booking asked for its return',
  })
  @ApiNotFoundResponse({ description: 'No such booking of mine' })
  @ApiServiceUnavailableResponse({
    description: 'The flights module is not connected yet',
  })
  seatMap(
    @CurrentUserId() userId: string,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: SeatMapQueryDto,
  ) {
    return this.seatSelection.seatMap(userId, id, query.leg);
  }

  @Patch(':id/seat')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Pick seats on one flight of my booking (FLT-28)',
    description:
      'Free of charge. Works on a Confirmed booking, or a held booking once the passenger details are in, until that flight departs. Each listed passenger gets the seat; passengers not listed keep theirs (list both to swap). Infants sit on a lap and get no seat. Two bookings can never get the same seat. Submitting new passenger details clears the seats; cancelling or changing the flight frees them.',
  })
  @ApiOkResponse({
    description: '{ leg, flightNumber, cabinClass, seats, booking }',
  })
  @ApiBadRequestResponse({
    description:
      'Invalid body, unknown passenger or seat, an infant, a seat or passenger listed twice, details not submitted, or the flight has departed',
  })
  @ApiNotFoundResponse({ description: 'No such booking of mine' })
  @ApiConflictResponse({
    description:
      'Seat already taken, booking not Confirmed or held, hold expired, or the booking changed meanwhile',
  })
  @ApiServiceUnavailableResponse({
    description: 'The flights module is not connected yet',
  })
  selectSeats(
    @CurrentUserId() userId: string,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: SelectSeatsDto,
  ) {
    return this.seatSelection.selectSeats(userId, id, dto);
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

  @Post(':id/release-hold')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Give back the seats of my unpaid hold (FLT-22)',
    description:
      'Ends a Pending Payment hold before payment starts, for a traveller who goes back to choose other cabins. A booking no longer on hold answers released: false.',
  })
  @ApiOkResponse({ description: '{ released: boolean }' })
  @ApiNotFoundResponse({ description: 'No such booking of mine' })
  @ApiConflictResponse({ description: 'Payment has already started' })
  releaseHold(
    @CurrentUserId() userId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.bookings.releaseMyHold(userId, id);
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
