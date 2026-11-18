import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { assertPaymentEligible, PayableBooking } from './payment-eligibility';

describe('Payment eligibility', () => {
  const now = new Date('2026-11-01T12:00:00.000Z');

  function validBooking(): PayableBooking {
    return {
      bookingId: 'booking-123',
      userId: 'user-123',
      status: 'Pending Payment',
      holdExpiresAt: new Date('2026-11-01T12:15:00.000Z'),
      policiesAcceptedAt: new Date('2026-11-01T11:59:00.000Z'),
      amountMinor: 15000,
      currency: 'USD',
    };
  }

  it('accepts an eligible booking', () => {
    expect(() =>
      assertPaymentEligible(validBooking(), 'user-123', now),
    ).not.toThrow();
  });

  it('rejects a missing booking', () => {
    expect(() => assertPaymentEligible(null, 'user-123', now)).toThrow(
      NotFoundException,
    );
  });

  it('hides bookings owned by another user', () => {
    expect(() =>
      assertPaymentEligible(validBooking(), 'different-user', now),
    ).toThrow(NotFoundException);
  });

  it('rejects bookings not awaiting payment', () => {
    const booking = validBooking();
    booking.status = 'Confirmed';

    expect(() => assertPaymentEligible(booking, 'user-123', now)).toThrow(
      ConflictException,
    );
  });

  it('rejects expired holds', () => {
    const booking = validBooking();
    booking.holdExpiresAt = new Date('2026-11-01T11:59:00.000Z');

    expect(() => assertPaymentEligible(booking, 'user-123', now)).toThrow(
      ConflictException,
    );
  });

  it('rejects holds expiring at the current instant', () => {
    const booking = validBooking();
    booking.holdExpiresAt = new Date(now);

    expect(() => assertPaymentEligible(booking, 'user-123', now)).toThrow(
      ConflictException,
    );
  });

  it('rejects bookings without policy acceptance', () => {
    const booking = validBooking();
    booking.policiesAcceptedAt = null;

    expect(() => assertPaymentEligible(booking, 'user-123', now)).toThrow(
      ForbiddenException,
    );
  });

  it('rejects zero or negative amounts', () => {
    for (const amount of [0, -100]) {
      const booking = validBooking();
      booking.amountMinor = amount;

      expect(() => assertPaymentEligible(booking, 'user-123', now)).toThrow(
        ConflictException,
      );
    }
  });

  it('rejects fractional amounts', () => {
    const booking = validBooking();
    booking.amountMinor = 10.5;

    expect(() => assertPaymentEligible(booking, 'user-123', now)).toThrow(
      ConflictException,
    );
  });

  it('rejects invalid currency codes', () => {
    const booking = validBooking();
    booking.currency = 'US';

    expect(() => assertPaymentEligible(booking, 'user-123', now)).toThrow(
      ConflictException,
    );
  });
});
