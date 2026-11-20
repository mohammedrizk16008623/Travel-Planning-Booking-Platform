
import {
  normalizeBookingCurrency,
  toStripeMinorUnits,
} from './stripe-booking-money';

describe('Stripe booking currency conversion', () => {
  it('normalizes supported currencies', () => {
    expect(normalizeBookingCurrency('egp')).toBe('EGP');
    expect(normalizeBookingCurrency(' usd ')).toBe('USD');
  });

  it('converts two-decimal currencies', () => {
    expect(toStripeMinorUnits(125.5, 'EGP')).toBe(12550);
    expect(toStripeMinorUnits(19.99, 'USD')).toBe(1999);
  });

  it('handles zero-decimal currencies', () => {
    expect(toStripeMinorUnits(1500, 'JPY')).toBe(1500);
  });

  it('rejects unsupported currencies', () => {
    expect(() => toStripeMinorUnits(100, 'XXX')).toThrow();
  });

  it('rejects invalid monetary amounts', () => {
    expect(() => toStripeMinorUnits(-10, 'USD')).toThrow();
    expect(() => toStripeMinorUnits(0, 'USD')).toThrow();
    expect(() => toStripeMinorUnits(NaN, 'USD')).toThrow();
  });

  it('does not silently round prices', () => {
    expect(() => toStripeMinorUnits(10.999, 'USD')).toThrow();
    expect(() => toStripeMinorUnits(12.5, 'JPY')).toThrow();
  });
});
