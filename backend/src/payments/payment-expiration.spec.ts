import {
  classifyPaymentIntentForExpiration,
  isBookingSafelyExpired,
  type PaymentExpirationDecision,
} from './payment-expiration';

describe('PaymentIntent expiration classification', () => {
  it.each([
    ['requires_payment_method', 'attempt_cancellation'],
    ['requires_confirmation', 'attempt_cancellation'],
    ['requires_action', 'attempt_cancellation'],
    ['requires_capture', 'attempt_cancellation'],
    ['canceled', 'already_canceled'],
    ['succeeded', 'payment_succeeded'],
    ['processing', 'reconciliation_required'],
  ] as const)(
    'classifies %s as %s',
    (status, expected: PaymentExpirationDecision) => {
      expect(
        classifyPaymentIntentForExpiration(status),
      ).toBe(expected);
    },
  );
});


describe('Booking expiration safety', () => {
  const now = new Date('2026-11-19T12:00:00Z');

  const expiredBooking = {
    bookingId: 'booking-123',
    status: 'Expired',
    holdExpiresAt: new Date('2026-11-19T11:50:00Z'),
  };

  it('accepts an expired booking', () => {
    expect(
      isBookingSafelyExpired(expiredBooking, 'booking-123', now),
    ).toBe(true);
  });

  it('rejects a confirmed booking', () => {
    expect(
      isBookingSafelyExpired(
        { ...expiredBooking, status: 'Confirmed' },
        'booking-123',
        now,
      ),
    ).toBe(false);
  });

  it('rejects a pending booking', () => {
    expect(
      isBookingSafelyExpired(
        { ...expiredBooking, status: 'Pending Payment' },
        'booking-123',
        now,
      ),
    ).toBe(false);
  });

  it('rejects a booking whose hold is still valid', () => {
    expect(
      isBookingSafelyExpired(
        {
          ...expiredBooking,
          holdExpiresAt: new Date('2026-11-19T12:10:00Z'),
        },
        'booking-123',
        now,
      ),
    ).toBe(false);
  });

  it('rejects a mismatched booking ID', () => {
    expect(
      isBookingSafelyExpired(expiredBooking, 'another-booking', now),
    ).toBe(false);
  });

  it('rejects missing booking data', () => {
    expect(
      isBookingSafelyExpired(null, 'booking-123', now),
    ).toBe(false);
  });

  it('rejects an invalid expiration timestamp', () => {
    expect(
      isBookingSafelyExpired(
        { ...expiredBooking, holdExpiresAt: new Date(NaN) },
        'booking-123',
        now,
      ),
    ).toBe(false);
  });
});
