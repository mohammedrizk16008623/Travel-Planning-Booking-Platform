import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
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
import { ListHotelReservationsQueryDto } from './dto/list-hotel-reservations-query.dto';
import { HotelModeratorReservationsService } from './hotel-moderator-reservations.service';

@ApiTags('Hotel Bookings')
@Controller('api/hotels')
export class HotelModeratorReservationsController {
  constructor(
    private readonly reservationsService: HotelModeratorReservationsService,
  ) {}

  @Get(':id/reservations')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary:
      'View the reservations of my assigned hotel: guest, dates and status (HTL-22)',
  })
  listReservations(
    @Param('id') id: string,
    @Query() query: ListHotelReservationsQueryDto,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.reservationsService.listForHotel(id, user.userId, query);
  }
}