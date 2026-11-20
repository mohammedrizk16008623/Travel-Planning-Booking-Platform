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
import { ReplyToReviewDto } from './dto/reply-to-review.dto';
import { UserStatus } from '../users/schemas/user.schema';

type ReviewWithAuthor = Omit<Review, 'userId'> & {
  _id: Types.ObjectId;
  userId: { _id: Types.ObjectId; name: string; status: UserStatus } | null;
};

/** ACC-12: what a deactivated (or missing) reviewer is shown as. */
export const DELETED_USER = 'Deleted user';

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
      throw new BadRequestException(
        'Send a rating and/or a comment to change.',
      );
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
  // GEN-09 / GEN-10: hooks for the admin moderation flow (admin module)
  // ==========================================================================

  /** GEN-09: true if the review exists and is shown publicly. */
  async isPubliclyVisible(reviewId: Types.ObjectId): Promise<boolean> {
    return (
      (await this.reviewModel
        .exists({ _id: reviewId, isHidden: false })
        .exec()) !== null
    );
  }

  /**
   * GEN-10: hide (or show again) any review. Hidden reviews are left out of
   * the public list and of the hotel's average rating, so the rating is
   * recalculated when the flag actually changes.
   */
  async setHidden(reviewId: Types.ObjectId, isHidden: boolean): Promise<void> {
    const changed = await this.reviewModel
      .findOneAndUpdate(
        { _id: reviewId, isHidden: !isHidden },
        { $set: { isHidden } },
      )
      .select('hotelId')
      .lean()
      .exec();
    if (changed) {
      await this.recalculateHotelRating(changed.hotelId);
      return;
    }
    if (!(await this.reviewModel.exists({ _id: reviewId }).exec())) {
      throw new NotFoundException('Review not found.');
    }
  }

  /** GEN-10: delete any review and recalculate the hotel's rating. */
  async adminRemove(reviewId: Types.ObjectId): Promise<void> {
    const deleted = await this.reviewModel
      .findOneAndDelete({ _id: reviewId })
      .select('hotelId')
      .lean()
      .exec();
    if (!deleted) {
      throw new NotFoundException('Review not found.');
    }
    await this.recalculateHotelRating(deleted.hotelId);
  }

  // ==========================================================================
  // HTL-26: Hotel moderator replies
  // ==========================================================================

  /**
   * POST /api/reviews/:id/reply
   *
   * Only the moderator assigned to the review's hotel may reply.
   * MongoDB atomically prevents multiple replies to the same review.
   */
  async replyToReview(
    moderatorId: string,
    reviewId: string,
    dto: ReplyToReviewDto,
  ) {
    const moderatorObjectId = toObjectId(moderatorId, 'moderator id');

    const reviewObjectId = toObjectId(reviewId, 'review id');

    // Defensive validation even when called outside the
    // HTTP controller's ValidationPipe.
    const reply = typeof dto.reply === 'string' ? dto.reply.trim() : '';

    if (reply.length === 0 || reply.length > 1000) {
      throw new BadRequestException(
        'Reply must contain between 1 and 1000 characters.',
      );
    }

    // Step 1: Verify that the review exists.
    const review = await this.reviewModel.findById(reviewObjectId).exec();

    if (!review) {
      throw new NotFoundException('Review not found.');
    }

    // Step 2: Verify the moderator is assigned
    // to the hotel associated with this review.
    const assignedHotel = await this.hotelModel
      .findOne({
        _id: review.hotelId,
        moderatorId: moderatorObjectId,
      })
      .exec();

    if (!assignedHotel) {
      throw new ForbiddenException(
        'You can only reply to reviews of your assigned hotel.',
      );
    }

    // Step 3: Hidden reviews cannot receive new replies.
    if (review.isHidden) {
      throw new ConflictException('Cannot reply to a hidden review.');
    }

    // Step 4: Atomically create the first reply.
    // The condition prevents simultaneous requests
    // from overwriting each other.
    const updated = await this.reviewModel
      .findOneAndUpdate(
        {
          _id: reviewObjectId,
          hotelId: review.hotelId,
          isHidden: false,
          $or: [
            { moderatorReply: { $exists: false } },
            { moderatorReply: null },
          ],
        },
        {
          $set: {
            moderatorReply: reply,
            moderatorRepliedAt: new Date(),
            moderatorReplyBy: moderatorObjectId,
          },
        },
        {
          new: true,
          runValidators: true,
        },
      )
      .exec();

    if (!updated) {
      throw new ConflictException(
        'This review already has a reply or is no longer available.',
      );
    }

    return {
      reviewId: updated._id.toString(),
      hotelId: updated.hotelId.toString(),
      moderatorReply: updated.moderatorReply,
      moderatorRepliedAt: updated.moderatorRepliedAt,
      moderatorId: updated.moderatorReplyBy?.toString() ?? null,
    };
  }

  // ==========================================================================
  // HTL-24
  // ==========================================================================

  async getForModeration(id: Types.ObjectId) {
    const review = await this.reviewModel.findById(id).lean().exec();
    if (!review) throw new NotFoundException('Review not found');
    return {
      id: review._id.toString(),
      hotelId: review.hotelId.toString(),
      authorId: review.userId.toString(),
      rating: review.rating,
      comment: review.comment ?? null,
      isHidden: review.isHidden,
      moderatorReply: review.moderatorReply ?? null,
      moderatorRepliedAt: review.moderatorRepliedAt ?? null,
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
    };
  }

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
        .populate('userId', 'name status')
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
        reviewerName:
          !r.userId || r.userId.status === UserStatus.DEACTIVATED
            ? DELETED_USER
            : r.userId.name,

        // HTL-26: Public moderator reply.
        moderatorReply: r.moderatorReply ?? null,
        moderatorRepliedAt: r.moderatorRepliedAt ?? null,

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
      {
        $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } },
      },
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

      // HTL-26
      moderatorReply: review.moderatorReply ?? null,
      moderatorRepliedAt: review.moderatorRepliedAt ?? null,

      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
    };
  }
}
