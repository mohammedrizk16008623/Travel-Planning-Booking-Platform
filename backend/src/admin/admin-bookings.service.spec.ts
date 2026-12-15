import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AdminBookingsService } from './admin-bookings.service';

describe('Admin booking lists (GEN-05, GEN-06)', () => {
  it('returns fixed-size pages with each flight time in its airport zone', async () => {
    const booking = {
      _id: new Types.ObjectId(),
      userId: new Types.ObjectId(),
      segments: [
        {
          airlineId: new Types.ObjectId(),
          origin: { timeZone: 'Africa/Cairo' },
          destination: { timeZone: 'Europe/London' },
        },
        { destination: { timeZone: 'Asia/Tokyo' } },
      ],
      departureTime: new Date('2027-01-12T22:30:00Z'),
      arrivalTime: new Date('2027-01-13T03:15:00Z'),
      createdAt: new Date(),
    };
    const find = jest.fn(() => ({
      exec: () => Promise.resolve(Array.from({ length: 11 }, () => booking)),
    }));
    const people = jest.fn((ids: string[]) =>
      Promise.resolve(
        new Map([[ids[0], { name: 'Laila', email: 'laila@example.com' }]]),
      ),
    );
    const service = new AdminBookingsService(
      { find } as never,
      {} as never,
      { people, hotels: () => Promise.resolve(new Map()) } as never,
    );

    await expect(
      service.listBookings({ type: 'flight', limit: '11' }),
    ).rejects.toThrow(BadRequestException);
    expect(find).not.toHaveBeenCalled();
    const page = await service.listBookings({ type: 'flight', page: '2' });
    expect(page.pagination).toMatchObject({ page: 2, limit: 10, total: 11 });
    expect(page.data).toHaveLength(1);
    // Names are read for the rows of this page only (ACC-17).
    expect(people).toHaveBeenCalledWith([booking.userId.toString()]);
    expect(page.data[0]).toMatchObject({
      userName: 'Laila',
      userEmail: 'laila@example.com',
      departureLocal: {
        date: '2027-01-13',
        time: '00:30',
        timeZone: 'Africa/Cairo',
      },
      arrivalLocal: {
        date: '2027-01-13',
        time: '12:15',
        timeZone: 'Asia/Tokyo',
      },
    });
  });
});
