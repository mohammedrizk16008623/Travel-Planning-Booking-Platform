import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { model, Types } from 'mongoose';

import { User, UserRole } from '../users/schemas/user.schema';
import { AuthenticatedUser } from './auth/authenticated-user';
import { BudgetSummaryService } from './budget-summary.service';
import { ExchangeRatesService } from './exchange-rates/exchange-rates.service';
import { ItinerariesService } from './itineraries.service';
import { ItineraryBookingsService } from './itinerary-bookings.service';
import { ReferenceDataService } from './reference-data.service';
import { Activity } from './schemas/activity.schema';
import { BudgetEntry } from './schemas/budget-entry.schema';
import {
  Itinerary,
  ItineraryDocument,
  ItinerarySchema,
} from './schemas/itinerary.schema';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
} from './schemas/reference-data.schema';
import { TransportCost } from './schemas/transport-cost.schema';
import { mockQuery } from './testing/mock-query';
import { ItineraryBooking } from './schemas/itinerary-booking.schema';

/*
 * The test compiler builds each file on its own, so it cannot see that the
 * hotel bookings module's `status` enum is a string and fails to load that
 * schema (the real build is fine). These tests replace the reservations
 * service anyway, so its module is swapped for an empty stand-in.
 */
jest.mock('../hotel-bookings/hotel-reservations.service', () => ({
  HotelReservationsService: class HotelReservationsService {},
}));

const TestItinerary = model<Itinerary>('SummarySpecItinerary', ItinerarySchema);

const user: AuthenticatedUser = {
  userId: new Types.ObjectId().toString(),
  name: 'Yassin',
  role: UserRole.USER,
};

// 1 USD = 50 EGP = 0.9 EUR = 150 JPY
const RATES = {
  rates: { USD: 1, EGP: 50, EUR: 0.9, JPY: 150 },
  rateDate: '2026-11-04',
  fetchedAt: new Date('2026-11-04T08:00:00.000Z'),
  stale: false,
};

interface Summary {
  total: number;
  byCategory: Record<string, number>;
  byDay: { total: number; dayNumber: number }[];
  byCityGroup: { cityId: string; dayCount: number; subtotal: number }[];
}

/** The parts must add up to the total, to the cent. */
function expectConsistent(summary: Summary) {
  const cents = (n: number) => Math.round(n * 100);
  const sum = (values: number[]) =>
    values.reduce((acc, value) => acc + cents(value), 0);
  expect(sum(Object.values(summary.byCategory))).toBe(cents(summary.total));
  expect(sum(summary.byDay.map((d) => d.total))).toBe(cents(summary.total));
  expect(sum(summary.byCityGroup.map((g) => g.subtotal))).toBe(
    cents(summary.total),
  );
}

/** ITN-27 booking links: none in these tests. */
const bookingLinkModelMock = {
  find: jest.fn(() => mockQuery([])),
  deleteMany: jest.fn(() => mockQuery({ deletedCount: 0 })),
};

describe('BudgetSummaryService (ITN-14, ITN-18, ITN-09)', () => {
  let service: BudgetSummaryService;
  let itinerary: ItineraryDocument;
  let days: Types.ObjectId[];

  const budgetModel = { find: jest.fn() };
  const activityModel = { find: jest.fn() };
  const transportModel = { find: jest.fn() };
  const userModel = { findById: jest.fn() };
  const countryModel = {
    distinct: jest.fn(() => mockQuery(['EGP', 'EUR', 'JPY', 'USD'])),
  };
  const exchangeRates = { getRates: jest.fn() };
  const itineraryBookings = { bookingsForBudget: jest.fn() };
  const itinerariesService = { getOwnedOrThrow: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        BudgetSummaryService,
        { provide: ItineraryBookingsService, useValue: itineraryBookings },
        ReferenceDataService,
        { provide: ItinerariesService, useValue: itinerariesService },
        { provide: ExchangeRatesService, useValue: exchangeRates },
        { provide: `${BudgetEntry.name}Model`, useValue: budgetModel },
        { provide: `${Activity.name}Model`, useValue: activityModel },
        {
          provide: `${ItineraryBooking.name}Model`,
          useValue: bookingLinkModelMock,
        },
        { provide: `${TransportCost.name}Model`, useValue: transportModel },
        { provide: `${User.name}Model`, useValue: userModel },
        { provide: `${ITINERARY_COUNTRY_MODEL}Model`, useValue: countryModel },
        { provide: `${ITINERARY_AIRPORT_MODEL}Model`, useValue: {} },
        { provide: `${ITINERARY_CITY_MODEL}Model`, useValue: {} },
      ],
    }).compile();
    service = moduleRef.get(BudgetSummaryService);
    itineraryBookings.bookingsForBudget.mockResolvedValue([]);

    days = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
    itinerary = TestItinerary.hydrate({
      _id: new Types.ObjectId(),
      __v: 0,
      ownerId: new Types.ObjectId(user.userId),
      title: 'Trip',
      countries: ['EG', 'FR'],
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      visibility: 'private',
      isHidden: false,
      days: [
        { _id: days[0], cityId: 'cairo', notes: '' },
        { _id: days[1], cityId: 'cairo', notes: '' },
        { _id: days[2], cityId: 'paris', notes: '' },
      ],
      clonedFrom: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    itinerariesService.getOwnedOrThrow.mockResolvedValue(itinerary);
    exchangeRates.getRates.mockResolvedValue(RATES);
    userModel.findById.mockReturnValue(mockQuery({ preferredCurrency: 'EGP' }));

    // The worked example (target EGP):
    //   day 1 food           100 EGP  ->   100.00
    //   day 2 accommodation 1000 EGP  ->  1000.00
    //   day 2 activity cost   10 EUR  ->   555.56  (10 / 0.9 * 50)
    //   day 3 intercity       90 EUR  ->  5000.00
    //   day 3 food            20 USD  ->  1000.00
    //   a deleted day's entry 999 EGP ->  ignored
    budgetModel.find.mockReturnValue(
      mockQuery([
        { dayId: days[0], category: 'food', amount: 100, currency: 'EGP' },
        {
          dayId: days[1],
          category: 'accommodation',
          amount: 1000,
          currency: 'EGP',
        },
        { dayId: days[2], category: 'food', amount: 20, currency: 'USD' },
        {
          dayId: new Types.ObjectId(),
          category: 'food',
          amount: 999,
          currency: 'EGP',
        },
      ]),
    );
    activityModel.find.mockReturnValue(
      mockQuery([{ dayId: days[1], cost: { amount: 10, currency: 'EUR' } }]),
    );
    transportModel.find.mockReturnValue(
      mockQuery([{ dayId: days[2], amount: 90, currency: 'EUR' }]),
    );
  });

  const summarize = (currency?: string) =>
    service.getSummary(user, itinerary._id.toString(), currency) as Promise<
      Summary & Record<string, unknown>
    >;

  it('computes the worked example by category, day and city group', async () => {
    const summary = await summarize('EGP');

    expect(summary).toMatchObject({
      currency: 'EGP',
      total: 7655.56,
      byCategory: {
        food: 1100,
        accommodation: 1000,
        in_city_transport: 0,
        activities: 555.56,
        intercity_transport: 5000,
      },
    });
    expect(summary.byDay.map((d) => [d.dayNumber, d.total])).toEqual([
      [1, 100],
      [2, 1555.56],
      [3, 6000],
    ]);
    expect(
      summary.byCityGroup.map((g) => [g.cityId, g.dayCount, g.subtotal]),
    ).toEqual([
      ['cairo', 2, 1655.56],
      ['paris', 1, 6000],
    ]);
    expect(summary.exchangeRates).toEqual({
      provider: 'FXRatesAPI',
      rateDate: '2026-11-04',
      fetchedAt: RATES.fetchedAt,
      stale: false,
      used: { USD: 50, EUR: 55.555556 },
    });
    expectConsistent(summary);
  });

  it('only counts activities that have a cost (query filters cost != null)', async () => {
    await summarize('EGP');
    const [filter] = activityModel.find.mock.calls[0] as [
      Record<string, unknown>,
    ];
    expect(filter.cost).toEqual({ $ne: null });
  });

  it('uses whole yen when the display currency is JPY', async () => {
    const summary = await summarize('JPY');
    // 100 EGP = 2 USD = 300 JPY; everything converts to whole yen.
    expect(summary.byDay[0].total).toBe(300);
    expect(Number.isInteger(summary.total)).toBe(true);
    expectConsistent(summary);
  });

  it("defaults to the user's preferred currency (ACC-09)", async () => {
    userModel.findById.mockReturnValue(mockQuery({ preferredCurrency: 'EUR' }));
    const summary = await summarize();
    expect(summary.currency).toBe('EUR');
  });

  it('needs no exchange rates when everything is in the display currency', async () => {
    budgetModel.find.mockReturnValue(
      mockQuery([
        { dayId: days[0], category: 'food', amount: 0.1, currency: 'EGP' },
        { dayId: days[0], category: 'food', amount: 0.2, currency: 'EGP' },
      ]),
    );
    activityModel.find.mockReturnValue(mockQuery([]));
    transportModel.find.mockReturnValue(mockQuery([]));

    const summary = await summarize('EGP');

    expect(exchangeRates.getRates).not.toHaveBeenCalled();
    expect(summary.exchangeRates).toBeNull();
    expect(summary.total).toBe(0.3);
  });

  it('reports stale rates when the API was unavailable', async () => {
    exchangeRates.getRates.mockResolvedValue({ ...RATES, stale: true });
    const summary = await summarize('EGP');
    expect(summary.exchangeRates).toMatchObject({ stale: true });
  });

  it('rejects an unsupported requested currency with 400', async () => {
    await expect(summarize('GBP')).rejects.toThrow(
      new BadRequestException(
        'Unsupported currency: GBP. Supported: EGP, EUR, JPY, USD',
      ),
    );
  });

  it('explains when the preferred currency itself is unsupported', async () => {
    userModel.findById.mockReturnValue(mockQuery({ preferredCurrency: 'GBP' }));
    await expect(summarize()).rejects.toThrow(
      /Your preferred currency \(GBP\) is not supported/,
    );
  });

  it('a needed rate missing from the provider is a 503', async () => {
    exchangeRates.getRates.mockResolvedValue({
      ...RATES,
      rates: { USD: 1, EGP: 50 }, // no EUR
    });
    await expect(summarize('EGP')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('an itinerary with no days or costs has all-zero totals', async () => {
    itinerary.days.splice(0, itinerary.days.length);
    budgetModel.find.mockReturnValue(mockQuery([]));
    activityModel.find.mockReturnValue(mockQuery([]));
    transportModel.find.mockReturnValue(mockQuery([]));

    const summary = await summarize('EGP');
    expect(summary).toMatchObject({
      total: 0,
      byDay: [],
      byCityGroup: [],
      exchangeRates: null,
    });
  });

  it('ITN-27: linked bookings are a separate, unconverted EGP total; only counted ones add up', async () => {
    itineraryBookings.bookingsForBudget.mockResolvedValue([
      {
        label: 'Nile Hotel',
        amount: 1500.5,
        dayId: days[0].toString(),
        counted: true,
        status: 'Confirmed',
      },
      {
        label: 'Old hotel',
        amount: 800,
        dayId: days[1].toString(),
        counted: false,
        status: 'Cancelled',
      },
    ]);

    const summary = (await summarize('EUR')) as unknown as {
      total: number;
      bookings: {
        currency: string;
        total: number;
        items: { dayNumber: number }[];
      };
    };

    expect(summary.bookings.currency).toBe('EGP');
    expect(summary.bookings.total).toBe(1500.5);
    expect(summary.bookings.items.map((i) => i.dayNumber)).toEqual([1, 2]);
  });
});
