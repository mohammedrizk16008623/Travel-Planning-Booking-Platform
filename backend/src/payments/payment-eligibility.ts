import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

export interface PayableBooking {
  bookingId: string;
  userId: string;
  status: string;
  holdExpiresAt: Date;
  policiesAcceptedAt: Date | null;
  amountMinor: number;
  currency: string;
}

export function assertPaymentEligible(
  booking: PayableBooking | null,
  authenticatedUserId: string,
  now: Date = new Date(),
): asserts booking is PayableBooking {
  if (!booking || booking.userId !== authenticatedUserId) {
    throw new NotFoundException('Booking not found');
  }

  if (booking.status !== 'Pending Payment') {
    throw new ConflictException('Booking is not awaiting payment');
  }

  if (
    !(booking.holdExpiresAt instanceof Date) ||
    Number.isNaN(booking.holdExpiresAt.getTime()) ||
    booking.holdExpiresAt.getTime() <= now.getTime()
  ) {
    throw new ConflictException('Booking hold has expired');
  }

  if (
    !(booking.policiesAcceptedAt instanceof Date) ||
    Number.isNaN(booking.policiesAcceptedAt.getTime())
  ) {
    throw new ForbiddenException('Booking policies must be accepted');
  }

  if (!Number.isSafeInteger(booking.amountMinor) || booking.amountMinor <= 0) {
    throw new ConflictException('Invalid booking amount');
  }

  if (!/^[A-Z]{3}$/.test(booking.currency)) {
    throw new ConflictException('Invalid booking currency');
  }
}
