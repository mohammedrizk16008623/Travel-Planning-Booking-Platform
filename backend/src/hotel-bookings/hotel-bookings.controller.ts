import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUserId } from '../hotels/current-user-id.decorator';
import { UserRole } from '../users/schemas/user.schema';
import { CreateHotelBookingDto } from './dto/hotel-booking.dto';
import { ListHotelBookingsQueryDto } from './dto/list-hotel-bookings-query.dto';
import { HotelBookingsService } from './hotel-bookings.service';
import { HotelReservationsService } from './hotel-reservations.service';

@ApiTags('Hotel Bookings')
@Controller('api/hotel-bookings')
export class HotelBookingsController {
  constructor(
    private readonly bookingsService: HotelBookingsService,
    private readonly reservationsService: HotelReservationsService,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.USER)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary:
      'Book one or more rooms of a hotel and hold them for 10 minutes (HTL-16, HTL-18)',
    description:
      'Read the hotel policy first. To accept it for payment, send acceptPolicies: true and the displayed policy.updatedAt as policyUpdatedAt (PAY-02).',
  })
  create(@Body() dto: CreateHotelBookingDto, @CurrentUserId() userId: string) {
    return this.bookingsService.createHold(userId, dto);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.USER)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary:
      'List my hotel reservations as Upcoming, Past or Cancelled, 10 per page (HTL-20)',
  })
  listMine(
    @Query() query: ListHotelBookingsQueryDto,
    @CurrentUserId() userId: string,
  ) {
    return this.reservationsService.listMine(userId, query);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.USER)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Open the full details of one of my reservations (HTL-20)',
  })
  getMine(@Param('id') id: string, @CurrentUserId() userId: string) {
    return this.reservationsService.getMine(userId, id);
  }

  @Get(':id/cancellation-preview')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.USER)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary:
      'Preview the refund before cancelling, computed from the hotel tiers (HTL-21)',
  })
  previewCancellation(
    @Param('id') id: string,
    @CurrentUserId() userId: string,
  ) {
    return this.reservationsService.previewCancellation(userId, id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.USER)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary:
      'Cancel one of my Confirmed reservations before check-in and create the refund (HTL-21)',
  })
  cancel(@Param('id') id: string, @CurrentUserId() userId: string) {
    return this.reservationsService.cancel(userId, id);
  }
}
