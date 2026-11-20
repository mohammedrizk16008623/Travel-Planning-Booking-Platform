import {
  ageOn,
  generateBookingReference,
  generateTicketNumber,
  localDate,
  localTime,
  parseDateOnly,
  passengerTypeForAge,
  refundPercentageFor,
} from './flight-booking.rules';
import { PassengerType } from './flight-bookings.constants';

describe('flight booking rules', () => {
  describe('refundPercentageFor (FLT-26)', () => {
    const tiers = [
      { hoursBeforeDeparture: 24, refundPercentage: 50 },
      { hoursBeforeDeparture: 168, refundPercentage: 80 },
    ];

    it.each([
      [500, 80],
      [168, 80],
      [167.9, 50],
      [24, 50],
      [23.9, 0],
      [0, 0],
    ])('%d hours before departure refunds %d %%', (hours, expected) => {
      expect(refundPercentageFor(tiers, hours)).toBe(expected);
    });

    it('refunds nothing without a policy', () => {
      expect(refundPercentageFor([], 1000)).toBe(0);
    });
  });

  describe('ages and passenger types', () => {
    it('counts birthdays exactly', () => {
      const dob = '2014-06-15';
      expect(ageOn(dob, '2026-06-14')).toBe(11);
      expect(ageOn(dob, '2026-06-15')).toBe(12);
    });

    it.each([
      [0, PassengerType.INFANT],
      [1, PassengerType.INFANT],
      [2, PassengerType.CHILD],
      [11, PassengerType.CHILD],
      [12, PassengerType.ADULT],
      [80, PassengerType.ADULT],
    ])('age %d is %s', (age, type) => {
      expect(passengerTypeForAge(age)).toBe(type);
    });
  });

  describe('parseDateOnly', () => {
    it('accepts real dates as UTC midnight', () => {
      expect(parseDateOnly('2024-02-29', 'x').toISOString()).toBe(
        '2024-02-29T00:00:00.000Z',
      );
    });

    it.each(['2023-02-29', '2024-13-01', '2024-1-01', 'tomorrow'])(
      'rejects %s',
      (value) => {
        expect(() => parseDateOnly(value, 'x')).toThrow();
      },
    );
  });

  describe('local airport time (FLT-23)', () => {
    const instant = new Date('2030-07-01T22:30:00Z');

    it('converts to the airport time zone', () => {
      expect(localTime(instant, 'Asia/Dubai')).toEqual({
        date: '2030-07-02',
        time: '02:30',
        utcOffset: '+04:00',
        timeZone: 'Asia/Dubai',
      });
      expect(localDate(instant, 'America/New_York')).toBe('2030-07-01');
    });

    it('handles UTC itself', () => {
      expect(localTime(instant, 'UTC').utcOffset).toBe('+00:00');
    });
  });

  describe('identifiers', () => {
    it('makes 6-character references without look-alike characters', () => {
      for (let i = 0; i < 200; i++) {
        expect(generateBookingReference()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
      }
    });

    it('makes 13-digit ticket numbers', () => {
      expect(generateTicketNumber()).toMatch(/^\d{13}$/);
    });
  });
});
