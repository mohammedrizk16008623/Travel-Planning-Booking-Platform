
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';

import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUserId } from '../hotels/current-user-id.decorator';
import { UserRole } from '../users/schemas/user.schema';
import { ListHotelReviewsQueryDto } from './dto/list-hotel-reviews-query.dto';
import { CreateReviewDto, UpdateReviewDto } from './dto/review.dto';
import { ReviewsService } from './reviews.service';
import { ReplyToReviewDto } from './dto/reply-to-review.dto';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';


@ApiTags('Hotel Reviews')
@Controller('api')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Post('hotel-bookings/:id/review')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.USER)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary:
      'Rate (1-5) and review a Completed reservation, once per reservation (HTL-23)',
  })
  create(
    @Param('id') bookingId: string,
    @Body() dto: CreateReviewDto,
    @CurrentUserId() userId: string,
  ) {
    return this.reviewsService.create(userId, bookingId, dto);
  }

  @Patch('reviews/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.USER)
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Edit my own review (HTL-23)' })
  update(
    @Param('id') reviewId: string,
    @Body() dto: UpdateReviewDto,
    @CurrentUserId() userId: string,
  ) {
    return this.reviewsService.update(userId, reviewId, dto);
  }

  @Delete('reviews/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.USER)
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Delete my own review (HTL-23)' })
  remove(@Param('id') reviewId: string, @CurrentUserId() userId: string) {
    return this.reviewsService.remove(userId, reviewId);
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

  /**
   * HTL-26 (Optional)
   * Hotel moderator replies to a review.
   */
  @Post('reviews/:id/reply')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Reply to a hotel review (HTL-26)',
    description:
      'Only the moderator assigned to the reviewed hotel may reply. A review can receive one reply.',
  })
  replyToReview(
    @Param('id') reviewId: string,
    @Body() dto: ReplyToReviewDto,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user?.userId) {
      throw new UnauthorizedException(
        'Authentication required',
      );
    }

    return this.reviewsService.replyToReview(
      request.user.userId,
      reviewId,
      dto,
    );
  }
}
