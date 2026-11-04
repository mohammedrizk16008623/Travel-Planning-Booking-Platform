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
});
