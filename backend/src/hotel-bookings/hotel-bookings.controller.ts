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
import {
  ACCESS_TOKEN_COOKIE,
  CurrentHotelUser,
  HotelRoles,
  HotelRolesGuard,
  HotelsAuthGuard,
} from '../hotels/auth/hotels-auth.guard';
import type { HotelUser } from '../hotels/auth/hotels-auth.guard';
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
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.USER)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary:
      'Book one or more rooms of a hotel and hold them for 10 minutes (HTL-16, HTL-18)',
  })
  create(
    @Body() dto: CreateHotelBookingDto,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.bookingsService.createHold(user.userId, dto);
  }

  @Get()
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.USER)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary:
      'List my hotel reservations as Upcoming, Past or Cancelled, 10 per page (HTL-20)',
  })
  listMine(
    @Query() query: ListHotelBookingsQueryDto,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.reservationsService.listMine(user.userId, query);
  }

  @Get(':id')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.USER)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'Open the full details of one of my reservations (HTL-20)',
  })
  getMine(@Param('id') id: string, @CurrentHotelUser() user: HotelUser) {
    return this.reservationsService.getMine(user.userId, id);
  }

  @Get(':id/cancellation-preview')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.USER)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary:
      'Preview the refund before cancelling, computed from the hotel tiers (HTL-21)',
  })
  previewCancellation(
    @Param('id') id: string,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.reservationsService.previewCancellation(user.userId, id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.USER)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary:
      'Cancel one of my Confirmed reservations before check-in and create the refund (HTL-21)',
  })
  cancel(@Param('id') id: string, @CurrentHotelUser() user: HotelUser) {
    return this.reservationsService.cancel(user.userId, id);
  }
}