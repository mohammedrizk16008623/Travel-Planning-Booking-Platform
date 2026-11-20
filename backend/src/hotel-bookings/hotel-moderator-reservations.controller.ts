import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUserId } from '../hotels/current-user-id.decorator';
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
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary:
      'View the reservations of my assigned hotel: guest, dates and status (HTL-22)',
  })
  listReservations(
    @Param('id') id: string,
    @Query() query: ListHotelReservationsQueryDto,
    @CurrentUserId() userId: string,
  ) {
    return this.reservationsService.listForHotel(id, userId, query);
  }
}
