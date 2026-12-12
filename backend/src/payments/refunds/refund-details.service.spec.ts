import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';

import { BookingType } from '../schemas/payment.schema';
import { BookingRefundStatus } from './booking-refund.schema';
import { RefundDetailsService } from './refund-details.service';

describe('PAY-03: RefundDetailsService', () => {
  const userId = new Types.ObjectId();
  const refundId = new Types.ObjectId();
  const bookingId = new Types.ObjectId();
  const paymentId = new Types.ObjectId();

  const refunds = {
    findById: jest.fn(),
    find: jest.fn(),
  };

  const hotelBookings = {
    findOne: jest.fn(),
  };

  const flightBookings = {
    findOne: jest.fn(),
  };

  const service = new RefundDetailsService(
    refunds as never,
    hotelBookings as never,
    flightBookings as never,
  );

  function mockRefund(
    status: BookingRefundStatus,
    bookingType = BookingType.HOTEL,
  ) {
    refunds.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        _id: refundId,
        bookingId: bookingId.toString(),
        paymentId,
        bookingType,
        reason: 'cancellation',
        amountMinor: 5000,
        currency: 'EGP',
        status,
        stripeRefundId: 're_test_123',
        createdAt: new Date('2026-11-20'),
        updatedAt: new Date('2026-11-20'),
      }),
    });
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects an invalid refund ID', async () => {
    await expect(
      service.getForUser('invalid', userId.toString()),
    ).rejects.toThrow(NotFoundException);

    expect(refunds.findById).not.toHaveBeenCalled();
  });

  it('rejects a nonexistent refund', async () => {
    refunds.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    await expect(
      service.getForUser(refundId.toString(), userId.toString()),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects a refund belonging to another user', async () => {
    mockRefund(BookingRefundStatus.SUCCEEDED);

    hotelBookings.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    await expect(
      service.getForUser(refundId.toString(), userId.toString()),
    ).rejects.toThrow(NotFoundException);
  });

  it.each([
    [BookingRefundStatus.REQUESTING, 'Pending'],
    [BookingRefundStatus.PENDING, 'Pending'],
    [BookingRefundStatus.SUCCEEDED, 'Refunded'],
    [BookingRefundStatus.FAILED, 'Failed'],
  ])('maps %s to %s', async (internalStatus, expectedStatus) => {
    mockRefund(internalStatus);

    hotelBookings.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        _id: bookingId,
        userId,
      }),
    });

    const result = await service.getForUser(
      refundId.toString(),
      userId.toString(),
    );

    expect(result.status).toBe(expectedStatus);
    expect(result.amountMinor).toBe(5000);
    expect(result.currency).toBe('EGP');
  });

  it('shows a flight refund from two charges as one (FLT-27)', async () => {
    mockRefund(BookingRefundStatus.SUCCEEDED, BookingType.FLIGHT);
    refunds.find.mockReturnValue({
      exec: jest.fn().mockResolvedValue([
        { amountMinor: 5000, status: BookingRefundStatus.SUCCEEDED },
        { amountMinor: 1500, status: BookingRefundStatus.PENDING },
      ]),
    });
    flightBookings.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue({ _id: bookingId, userId }),
    });

    await expect(
      service.getForUser(refundId.toString(), userId.toString()),
    ).resolves.toMatchObject({
      reason: 'cancellation',
      amountMinor: 6500,
      status: 'Pending',
    });
  });

  it('verifies flight booking ownership', async () => {
    mockRefund(BookingRefundStatus.SUCCEEDED, BookingType.FLIGHT);
    refunds.find.mockReturnValue({
      exec: jest
        .fn()
        .mockResolvedValue([
          { amountMinor: 5000, status: BookingRefundStatus.SUCCEEDED },
        ]),
    });

    flightBookings.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        _id: bookingId,
        userId,
      }),
    });

    const result = await service.getForUser(
      refundId.toString(),
      userId.toString(),
    );

    expect(result.status).toBe('Refunded');
    expect(flightBookings.findOne).toHaveBeenCalledWith({
      _id: bookingId,
      userId,
    });
    expect(hotelBookings.findOne).not.toHaveBeenCalled();
  });
});
