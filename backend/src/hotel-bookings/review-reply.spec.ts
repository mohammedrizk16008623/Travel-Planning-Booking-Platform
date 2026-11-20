
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { ReplyToReviewDto } from './dto/reply-to-review.dto';
import { ReviewsService } from './reviews.service';

import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUserId } from '../hotels/current-user-id.decorator';


describe('HTL-26: Hotel moderator replies', () => {
  const moderatorId = new Types.ObjectId();
  const reviewId = new Types.ObjectId();
  const hotelId = new Types.ObjectId();

  const reviewModel = {
    findById: jest.fn(),
    findOneAndUpdate: jest.fn(),
  };

  const hotelModel = {
    findOne: jest.fn(),
  };

  let service: ReviewsService;

  function query(result: unknown) {
    return {
      exec: jest.fn().mockResolvedValue(result),
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();

    service = new ReviewsService(
      reviewModel as never,
      {} as never,
      hotelModel as never,
      {} as never,
    );

    reviewModel.findById.mockReturnValue(
      query({
        _id: reviewId,
        hotelId,
        isHidden: false,
      }),
    );

    hotelModel.findOne.mockReturnValue(
      query({
        _id: hotelId,
        moderatorId,
      }),
    );

    reviewModel.findOneAndUpdate.mockReturnValue(
      query({
        _id: reviewId,
        hotelId,
        moderatorReply: 'Thank you!',
        moderatorReplyBy: moderatorId,
        moderatorRepliedAt: new Date(),
      }),
    );
  });

  it('allows the assigned moderator to reply', async () => {
    const result = await service.replyToReview(
      moderatorId.toString(),
      reviewId.toString(),
      { reply: 'Thank you!' },
    );

    expect(result).toMatchObject({
      reviewId: reviewId.toString(),
      hotelId: hotelId.toString(),
      moderatorReply: 'Thank you!',
      moderatorId: moderatorId.toString(),
    });
  });

  it('checks the moderator assignment', async () => {
    await service.replyToReview(
      moderatorId.toString(),
      reviewId.toString(),
      { reply: 'Thank you!' },
    );

    expect(hotelModel.findOne).toHaveBeenCalledWith({
      _id: hotelId,
      moderatorId,
    });
  });

  it('stores the reply using a conditional MongoDB update', async () => {
    await service.replyToReview(
      moderatorId.toString(),
      reviewId.toString(),
      { reply: 'Thank you!' },
    );

    expect(
      reviewModel.findOneAndUpdate,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: reviewId,
        hotelId,
        isHidden: false,
        $or: [
          { moderatorReply: { $exists: false } },
          { moderatorReply: null },
        ],
      }),
      {
        $set: {
          moderatorReply: 'Thank you!',
          moderatorRepliedAt: expect.any(Date),
          moderatorReplyBy: moderatorId,
        },
      },
      {
        new: true,
        runValidators: true,
      },
    );
  });

  it('rejects a review that does not exist', async () => {
    reviewModel.findById.mockReturnValue(
      query(null),
    );

    await expect(
      service.replyToReview(
        moderatorId.toString(),
        reviewId.toString(),
        { reply: 'Hello' },
      ),
    ).rejects.toThrow(NotFoundException);

    expect(
      reviewModel.findOneAndUpdate,
    ).not.toHaveBeenCalled();
  });

  it('rejects a moderator assigned to another hotel', async () => {
    hotelModel.findOne.mockReturnValue(
      query(null),
    );

    await expect(
      service.replyToReview(
        moderatorId.toString(),
        reviewId.toString(),
        { reply: 'Hello' },
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(
      reviewModel.findOneAndUpdate,
    ).not.toHaveBeenCalled();
  });

  it('rejects hidden reviews', async () => {
    reviewModel.findById.mockReturnValue(
      query({
        _id: reviewId,
        hotelId,
        isHidden: true,
      }),
    );

    await expect(
      service.replyToReview(
        moderatorId.toString(),
        reviewId.toString(),
        { reply: 'Hello' },
      ),
    ).rejects.toThrow(ConflictException);

    expect(
      reviewModel.findOneAndUpdate,
    ).not.toHaveBeenCalled();
  });

  it('rejects duplicate replies', async () => {
    reviewModel.findOneAndUpdate.mockReturnValue(
      query(null),
    );

    await expect(
      service.replyToReview(
        moderatorId.toString(),
        reviewId.toString(),
        { reply: 'Another reply' },
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects empty replies in the service', async () => {
    await expect(
      service.replyToReview(
        moderatorId.toString(),
        reviewId.toString(),
        { reply: '   ' },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects replies longer than 1000 characters', async () => {
    await expect(
      service.replyToReview(
        moderatorId.toString(),
        reviewId.toString(),
        { reply: 'x'.repeat(1001) },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  describe('ReplyToReviewDto validation', () => {
    it('accepts a valid trimmed reply', async () => {
      const dto = plainToInstance(
        ReplyToReviewDto,
        { reply: '  Thank you!  ' },
      );

      expect(dto.reply).toBe('Thank you!');
      expect(await validate(dto)).toHaveLength(0);
    });

    it.each([
      ['missing', {}],
      ['empty', { reply: '' }],
      ['whitespace-only', { reply: '   ' }],
      ['non-string', { reply: 123 }],
      ['too long', { reply: 'x'.repeat(1001) }],
    ])('rejects %s replies', async (_name, payload) => {
      const dto = plainToInstance(
        ReplyToReviewDto,
        payload,
      );

      expect((await validate(dto)).length).toBeGreaterThan(0);
    });
  });
});
