import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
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
import { ListHotelReviewsQueryDto } from './dto/list-hotel-reviews-query.dto';
import { CreateReviewDto, UpdateReviewDto } from './dto/review.dto';
import { ReviewsService } from './reviews.service';

@ApiTags('Hotel Reviews')
@Controller('api')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Post('hotel-bookings/:id/review')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.USER)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary:
      'Rate (1-5) and review a Completed reservation, once per reservation (HTL-23)',
  })
  create(
    @Param('id') bookingId: string,
    @Body() dto: CreateReviewDto,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.reviewsService.create(user.userId, bookingId, dto);
  }

  @Patch('reviews/:id')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.USER)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({ summary: 'Edit my own review (HTL-23)' })
  update(
    @Param('id') reviewId: string,
    @Body() dto: UpdateReviewDto,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.reviewsService.update(user.userId, reviewId, dto);
  }

  @Delete('reviews/:id')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.USER)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({ summary: 'Delete my own review (HTL-23)' })
  remove(@Param('id') reviewId: string, @CurrentHotelUser() user: HotelUser) {
    return this.reviewsService.remove(user.userId, reviewId);
  }

  @Get('hotels/:id/reviews')
  @ApiOperation({
    summary:
      "A hotel's average rating, number of ratings and reviews, newest first, 10 per page (HTL-24)",
  })
  listForHotel(
    @Param('id') hotelId: string,
    @Query() query: ListHotelReviewsQueryDto,
  ) {
    return this.reviewsService.listForHotel(hotelId, query);
  }
}