import { Body, Controller, Post, UseGuards } from '@nestjs/common';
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
import { HotelBookingsService } from './hotel-bookings.service';

@ApiTags('Hotel Bookings')
@Controller('api/hotel-bookings')
export class HotelBookingsController {
  constructor(private readonly bookingsService: HotelBookingsService) {}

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
}