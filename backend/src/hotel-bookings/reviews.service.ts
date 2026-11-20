import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Hotel, HotelDocument } from '../hotels/schemas/hotel.schema';
import { round2, toObjectId } from './date.util';
import { CreateReviewDto, UpdateReviewDto } from './dto/review.dto';
import { ListHotelReviewsQueryDto } from './dto/list-hotel-reviews-query.dto';
import { HotelBookingStatus, PAGE_SIZE } from './hotel-bookings.constants';
import { HotelBookingsService } from './hotel-bookings.service';
import {
  HotelBooking,
  HotelBookingDocument,
} from './schemas/hotel-booking.schema';
import { Review, ReviewDocument } from './schemas/review.schema';

type ReviewWithAuthor = Omit<Review, 'userId'> & {
  _id: Types.ObjectId;
  userId: { _id: Types.ObjectId; name: string } | null;
};

/** HTL-23 (submit / edit / delete a review) and HTL-24 (public review list). */
@Injectable()
export class ReviewsService {
  constructor(
    @InjectModel(Review.name)
    private readonly reviewModel: Model<ReviewDocument>,
    @InjectModel(HotelBooking.name)
    private readonly bookingModel: Model<HotelBookingDocument>,
    @InjectModel(Hotel.name) private readonly hotelModel: Model<HotelDocument>,
    private readonly bookings: HotelBookingsService,
  ) {}

  // ==========================================================================
  // HTL-23
  // ==========================================================================

  /** POST /api/hotel-bookings/:id/review */
  async create(userId: string, bookingId: string, dto: CreateReviewDto) {
    const booking = await this.loadOwnBookingForReview(userId, bookingId);

    try {
      const review = await this.reviewModel.create({
        bookingId: booking._id,
        hotelId: booking.hotelId,
        userId: booking.userId,
        rating: dto.rating,
        comment: dto.comment || undefined,
      });
      await this.recalculateHotelRating(booking.hotelId);
      return this.toResponse(review);
    } catch (error) {
      if ((error as { code?: number } | null)?.code === 11000) {
        throw new ConflictException(
          'This reservation already has a review. Edit or delete it instead.',
        );
      }
      throw error;
    }
  }

  /** PATCH /api/reviews/:id */
  async update(userId: string, reviewId: string, dto: UpdateReviewDto) {
    if (dto.rating === undefined && dto.comment === undefined) {
      throw new BadRequestException('Send a rating and/or a comment to change.');
    }
    const review = await this.findOwnReview(userId, reviewId);

    if (dto.rating !== undefined) review.rating = dto.rating;
    if (dto.comment !== undefined) {
      review.comment = dto.comment === '' ? undefined : dto.comment;
    }
    await review.save();

    await this.recalculateHotelRating(review.hotelId);
    return this.toResponse(review);
  }

  /** DELETE /api/reviews/:id */
  async remove(userId: string, reviewId: string) {
    const review = await this.findOwnReview(userId, reviewId);
    await review.deleteOne();
    await this.recalculateHotelRating(review.hotelId);
    return { message: 'Review deleted.' };
  }

  // ==========================================================================
  // HTL-24
  // ==========================================================================

  /** GET /api/hotels/:id/reviews (public) */
  async listForHotel(hotelId: string, query: ListHotelReviewsQueryDto) {
    const hotelObjectId = toObjectId(hotelId, 'hotel id');
    const hotel = await this.hotelModel.findById(hotelObjectId).lean();
    if (!hotel) throw new NotFoundException('Hotel not found.');

    const page = query.page ?? 1;
    const filter = { hotelId: hotelObjectId, isHidden: false };

    const [stats, rows] = await Promise.all([
      this.ratingStats(hotelObjectId),
      this.reviewModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .populate('userId', 'name')
        .lean(),
    ]);

    return {
      hotelId,
      averageRating: stats.averageRating,
      ratingsCount: stats.ratingsCount,
      items: (rows as unknown as ReviewWithAuthor[]).map((r) => ({
        id: r._id.toString(),
        rating: r.rating,
        comment: r.comment ?? null,
        reviewerName: r.userId?.name ?? 'Former user',
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      })),
      meta: {
        page,
        pageSize: PAGE_SIZE,
        totalItems: stats.ratingsCount,
        totalPages: Math.ceil(stats.ratingsCount / PAGE_SIZE),
      },
    };
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================

  /** The reservation must be the user's own and Completed (check-out passed). */
  private async loadOwnBookingForReview(userId: string, bookingId: string) {
    const userObjectId = toObjectId(userId, 'user id');
    const bookingObjectId = toObjectId(bookingId, 'reservation id');

    await this.bookings.expireStaleHolds();
    await this.bookings.markCompleted();

    const booking = await this.bookingModel.findOne({
      _id: bookingObjectId,
      userId: userObjectId,
    });
    if (!booking) throw new NotFoundException('Reservation not found.');

    if (booking.status !== HotelBookingStatus.COMPLETED) {
      throw new BadRequestException(
        booking.status === HotelBookingStatus.CONFIRMED
          ? 'You can review a stay only after the check-out date has passed.'
          : `Only Completed reservations can be reviewed (this one is ${booking.status}).`,
      );
    }
    return booking;
  }

  private async findOwnReview(userId: string, reviewId: string) {
    const review = await this.reviewModel.findById(
      toObjectId(reviewId, 'review id'),
    );
    if (!review) throw new NotFoundException('Review not found.');
    if (review.userId.toString() !== userId) {
      throw new ForbiddenException('You can only change your own review.');
    }
    return review;
  }

  /** Average and count over the visible reviews of one hotel. */
  private async ratingStats(hotelId: Types.ObjectId) {
    const [result] = await this.reviewModel.aggregate<{
      _id: null;
      average: number;
      count: number;
    }>([
      { $match: { hotelId, isHidden: false } },
      { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } },
    ]);
    return {
      averageRating: result ? round2(result.average) : null,
      ratingsCount: result?.count ?? 0,
    };
  }

  /**
   * HTL-23: keep the hotel's average rating and ratings count in sync. These
   * are the fields HotelsService reads for the rating filter and sort (HTL-12).
   * Unrated hotels get null so they are excluded when a rating filter is set.
   */
  private async recalculateHotelRating(hotelId: Types.ObjectId) {
    const { averageRating, ratingsCount } = await this.ratingStats(hotelId);
    await this.hotelModel.updateOne(
      { _id: hotelId },
      { $set: { averageRating, ratingsCount } },
    );
  }

  private toResponse(review: ReviewDocument) {
    return {
      id: review._id.toString(),
      bookingId: review.bookingId.toString(),
      hotelId: review.hotelId.toString(),
      rating: review.rating,
      comment: review.comment ?? null,
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
    };
  }
}