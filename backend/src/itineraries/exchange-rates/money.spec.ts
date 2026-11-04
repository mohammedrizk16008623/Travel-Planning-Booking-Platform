import { ServiceUnavailableException } from '@nestjs/common';

import {
  convertToMinorUnits,
  crossRate,
  currencyDecimals,
  fromMinorUnits,
} from './money';

// 1 USD = 50 EGP, 0.9 EUR, 150 JPY
const RATES = { USD: 1, EGP: 50, EUR: 0.9, JPY: 150 };

describe('money (ITN-14 / ITN-18 arithmetic)', () => {
  it('knows each currency’s decimal places', () => {
    expect(currencyDecimals('EGP')).toBe(2);
    expect(currencyDecimals('EUR')).toBe(2);
    expect(currencyDecimals('JPY')).toBe(0);
  });

  it('avoids floating-point drift: 0.1 + 0.2 is exactly 0.30', () => {
    expect(0.1 + 0.2).not.toBe(0.3); // the problem being avoided
    const minor =
      convertToMinorUnits(0.1, 'EGP', 'EGP', null) +
      convertToMinorUnits(0.2, 'EGP', 'EGP', null);
    expect(minor).toBe(30);
    expect(fromMinorUnits(minor, 'EGP')).toBe(0.3);
  });

  it('converts any pair through USD', () => {
    // 90 EUR = 100 USD = 5000 EGP
    expect(crossRate('EUR', 'EGP', RATES)).toBeCloseTo(55.5556, 4);
    expect(convertToMinorUnits(90, 'EUR', 'EGP', RATES)).toBe(500000);
    expect(convertToMinorUnits(100, 'USD', 'EUR', RATES)).toBe(9000);
    expect(convertToMinorUnits(100, 'EUR', 'USD', RATES)).toBe(11111);
  });

  it('rounds to whole yen for JPY (no decimals)', () => {
    // 10.01 USD = 1501.5 JPY -> 1502 yen
    expect(convertToMinorUnits(10.01, 'USD', 'JPY', RATES)).toBe(1502);
    expect(fromMinorUnits(1502, 'JPY')).toBe(1502);
  });

  it('sums of rounded parts always equal the reported total', () => {
    const parts = [33.33, 33.33, 33.34, 0.01, 19.99].map((amount) =>
      convertToMinorUnits(amount, 'EUR', 'EGP', RATES),
    );
    const total = parts.reduce((a, b) => a + b, 0);
    expect(
      parts.map((p) => fromMinorUnits(p, 'EGP')).reduce((a, b) => a + b, 0),
    ).toBeCloseTo(fromMinorUnits(total, 'EGP'), 9);
  });

  it('a missing rate is a 503 naming the currency', () => {
    expect(() => convertToMinorUnits(1, 'SAR', 'EGP', RATES)).toThrow(
      new ServiceUnavailableException(
        'No exchange rate available for SAR. Try again later.',
      ),
    );
  });

  it('same currency needs no rates at all', () => {
    expect(convertToMinorUnits(12.5, 'EUR', 'EUR', null)).toBe(1250);
  });

  describe('exact half of the smallest unit rounds UP (decimal-safe)', () => {
    // Plain floating point turns these exact halves into x.4999... and
    // rounds them down; the whole-number arithmetic must not.
    const HALF_RATES = { USD: 1, EUR: 0.5, EGP: 10, JPY: 1 };

    it.each([
      // [amount, from, to, expected minor units]
      [0.29, 'USD', 'EUR', 15], // Codex's example: 0.145 EUR -> 0.15
      [0.03, 'USD', 'EUR', 2], // 0.015 EUR -> 0.02
      [0.05, 'EGP', 'USD', 1], // 0.005 USD -> 0.01
      [2.5, 'USD', 'JPY', 3], // 2.5 yen -> 3 yen
      [1.15, 'USD', 'JPY', 1], // 1.15 yen -> 1 yen (below half)
      [1.15, 'EUR', 'EUR', 115], // same currency, no conversion
      [2.5, 'JPY', 'JPY', 3], // a JPY amount with decimals -> whole yen
    ])('%p %s -> %s = %p', (amount, from, to, expected) => {
      expect(convertToMinorUnits(amount, from, to, HALF_RATES)).toBe(expected);
    });

    it('stays exact for the largest allowed amount', () => {
      expect(convertToMinorUnits(999999999.99, 'EGP', 'EGP', null)).toBe(
        99999999999,
      );
      // 999,999,999.99 USD at 150 JPY = 149,999,999,998.5 -> half up
      expect(convertToMinorUnits(999999999.99, 'USD', 'JPY', RATES)).toBe(
        149999999999,
      );
    });
  });
});
