import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Error as MongooseError, model, Types } from 'mongoose';

import { UserRole } from '../users/schemas/user.schema';
import { AuthenticatedUser } from './auth/authenticated-user';
import { BudgetEntriesService } from './budget-entries.service';
import { ItinerariesService } from './itineraries.service';
import { ReferenceDataService } from './reference-data.service';
import {
  BudgetCategory,
  BudgetEntry,
  BudgetEntryDocument,
  BudgetEntrySchema,
} from './schemas/budget-entry.schema';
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
import {
  TransportCost,
  TransportCostDocument,
  TransportCostSchema,
  TransportMode,
} from './schemas/transport-cost.schema';
import { TransportCostsService } from './transport-costs.service';
import { FAKE_SESSION, fakeConnection } from './testing/fake-transaction';
import { mockQuery } from './testing/mock-query';
import { ItineraryBooking } from './schemas/itinerary-booking.schema';

/**
 * Budget entries (ITN-14) and transport costs (ITN-16) with REAL in-memory
 * Mongoose documents and the real ReferenceDataService; only database calls
 * and the itinerary service are mocked.
 */
const TestItinerary = model<Itinerary>('BudgetsSpecItinerary', ItinerarySchema);
const TestBudget = model<BudgetEntry>('BudgetsSpecEntry', BudgetEntrySchema);
const TestTransport = model<TransportCost>(
  'BudgetsSpecTransport',
  TransportCostSchema,
);

const user: AuthenticatedUser = {
  userId: new Types.ObjectId().toString(),
  name: 'Yassin',
  role: UserRole.USER,
};

const SEEDED_CITIES = ['cairo', 'paris', 'london'];

function makeItinerary(): ItineraryDocument {
  return TestItinerary.hydrate({
    _id: new Types.ObjectId(),
    __v: 0,
    ownerId: new Types.ObjectId(user.userId),
    title: 'Trip',
    countries: ['EG', 'FR'],
    startDate: new Date('2026-12-01T00:00:00.000Z'),
    visibility: 'private',
    isHidden: false,
    days: [
      { _id: new Types.ObjectId(), cityId: 'cairo', notes: '' },
      { _id: new Types.ObjectId(), cityId: 'paris', notes: '' },
    ],
    clonedFrom: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

/** ITN-27 booking links: none in these tests. */
const bookingLinkModelMock = {
  find: jest.fn(() => mockQuery([])),
  deleteMany: jest.fn(() => mockQuery({ deletedCount: 0 })),
};

describe('Budget entries and transport costs', () => {
  let budgets: BudgetEntriesService;
  let transports: TransportCostsService;
  let itinerary: ItineraryDocument;

  const budgetModel = {
    create: jest.fn(),
    findOne: jest.fn(),
    deleteOne: jest.fn(),
  };
  const transportModel = {
    create: jest.fn(),
    findOne: jest.fn(),
    deleteOne: jest.fn(),
  };
  const countryModel = {
    distinct: jest.fn(() => mockQuery(['EGP', 'EUR', 'JPY'])),
  };
  const cityModel = {
    find: jest.fn((filter: { city_id: { $in: string[] } }) =>
      mockQuery(
        filter.city_id.$in
          .filter((id) => SEEDED_CITIES.includes(id))
          .map((city_id) => ({ city_id })),
      ),
    ),
  };
  const connection = fakeConnection();
  const itinerariesService = {
    getOwnedOrThrow: jest.fn(),
    lockDayForWrite: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        BudgetEntriesService,
        TransportCostsService,
        ReferenceDataService,
        { provide: `${BudgetEntry.name}Model`, useValue: budgetModel },
        {
          provide: `${ItineraryBooking.name}Model`,
          useValue: bookingLinkModelMock,
        },
        { provide: `${TransportCost.name}Model`, useValue: transportModel },
        { provide: `${ITINERARY_COUNTRY_MODEL}Model`, useValue: countryModel },
        { provide: `${ITINERARY_AIRPORT_MODEL}Model`, useValue: {} },
        { provide: `${ITINERARY_CITY_MODEL}Model`, useValue: cityModel },
        { provide: getConnectionToken(), useValue: connection },
        { provide: ItinerariesService, useValue: itinerariesService },
      ],
    }).compile();
    budgets = moduleRef.get(BudgetEntriesService);
    transports = moduleRef.get(TransportCostsService);

    itinerary = makeItinerary();
    itinerariesService.getOwnedOrThrow.mockResolvedValue(itinerary);
    itinerariesService.lockDayForWrite.mockResolvedValue(undefined);
    budgetModel.create.mockImplementation((docs: Record<string, unknown>[]) =>
      Promise.resolve(
        docs.map((d) =>
          TestBudget.hydrate({ _id: new Types.ObjectId(), ...d }),
        ),
      ),
    );
    transportModel.create.mockImplementation(
      (docs: Record<string, unknown>[]) =>
        Promise.resolve(
          docs.map((d) =>
            TestTransport.hydrate({ _id: new Types.ObjectId(), ...d }),
          ),
        ),
    );
  });

  const id = () => itinerary._id.toString();
  const dayId = (i: number) => itinerary.days[i]._id.toString();

  describe('BudgetEntriesService (ITN-14)', () => {
    it('creates an entry inside a transaction that re-checks the day', async () => {
      const view = await budgets.create(user, id(), dayId(0), {
        category: BudgetCategory.FOOD,
        amount: 350.5,
        currency: 'EGP',
      });

      expect(view).toMatchObject({
        category: 'food',
        amount: 350.5,
        currency: 'EGP',
        note: '',
        dayId: dayId(0),
      });
      expect(itinerariesService.lockDayForWrite).toHaveBeenCalledWith(
        itinerary,
        dayId(0),
        FAKE_SESSION,
      );
      const [, options] = budgetModel.create.mock.calls[0] as [
        unknown,
        { session: unknown },
      ];
      expect(options.session).toBe(FAKE_SESSION);
    });

    it('rejects an unsupported currency with 400 and creates nothing', async () => {
      await expect(
        budgets.create(user, id(), dayId(0), {
          category: BudgetCategory.FOOD,
          amount: 1,
          currency: 'GBP',
        }),
      ).rejects.toThrow(
        new BadRequestException(
          'Unsupported currency: GBP. Supported: EGP, EUR, JPY',
        ),
      );
      expect(budgetModel.create).not.toHaveBeenCalled();
    });

    it('returns 404 for a day of another itinerary', async () => {
      await expect(
        budgets.create(user, id(), new Types.ObjectId().toString(), {
          category: BudgetCategory.FOOD,
          amount: 1,
          currency: 'EGP',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('returns 404 (no orphan) when the day is deleted at the same moment', async () => {
      itinerariesService.lockDayForWrite.mockRejectedValue(
        new NotFoundException('Day not found in this itinerary'),
      );
      await expect(
        budgets.create(user, id(), dayId(0), {
          category: BudgetCategory.FOOD,
          amount: 1,
          currency: 'EGP',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(budgetModel.create).not.toHaveBeenCalled();
    });

    describe('update / remove', () => {
      let entry: BudgetEntryDocument;
      let save: jest.SpyInstance;

      beforeEach(() => {
        entry = TestBudget.hydrate({
          _id: new Types.ObjectId(),
          __v: 0,
          ownerId: itinerary.ownerId,
          itineraryId: itinerary._id,
          dayId: itinerary.days[0]._id,
          category: 'food',
          amount: 10,
          currency: 'EGP',
          note: 'old',
        });
        save = jest.spyOn(entry, 'save').mockResolvedValue(entry);
        budgetModel.findOne.mockReturnValue(mockQuery(entry));
      });

      it('changes only the sent fields; "" clears the note', async () => {
        const view = await budgets.update(user, entry._id.toString(), {
          amount: 0,
          note: '',
        });
        expect(view).toMatchObject({
          category: 'food',
          amount: 0,
          currency: 'EGP',
          note: '',
        });
        expect(save).toHaveBeenCalled();
      });

      it('validates a new currency', async () => {
        await expect(
          budgets.update(user, entry._id.toString(), { currency: 'USD' }),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(save).not.toHaveBeenCalled();
      });

      it('rejects an empty update with 400', async () => {
        await expect(
          budgets.update(user, entry._id.toString(), {}),
        ).rejects.toThrow(new BadRequestException('Nothing to update'));
      });

      it('turns a VersionError into 409', async () => {
        save.mockRejectedValue(
          new MongooseError.VersionError(entry, 0, ['amount']),
        );
        await expect(
          budgets.update(user, entry._id.toString(), { amount: 5 }),
        ).rejects.toBeInstanceOf(ConflictException);
      });

      it('returns 404 for a missing or not-owned entry', async () => {
        budgetModel.findOne.mockReturnValue(mockQuery(null));
        await expect(
          budgets.update(user, entry._id.toString(), { amount: 5 }),
        ).rejects.toBeInstanceOf(NotFoundException);
      });

      it('deletes within the owner scope; 404 if nothing deleted', async () => {
        budgetModel.deleteOne.mockReturnValue(mockQuery({ deletedCount: 1 }));
        await budgets.remove(user, entry._id.toString());
        const [filter] = budgetModel.deleteOne.mock.calls[0] as [
          { ownerId: Types.ObjectId },
        ];
        expect(filter.ownerId.toString()).toBe(user.userId);

        budgetModel.deleteOne.mockReturnValue(mockQuery({ deletedCount: 0 }));
        await expect(
          budgets.remove(user, entry._id.toString()),
        ).rejects.toBeInstanceOf(NotFoundException);
      });
    });
  });

  describe('TransportCostsService (ITN-16)', () => {
    const validCost = () => ({
      mode: TransportMode.FLIGHT,
      fromCityId: 'cairo',
      toCityId: 'paris',
      amount: 4200,
      currency: 'EUR',
      dayId: dayId(1),
    });

    it('creates a transport cost on the day of travel', async () => {
      const view = await transports.create(user, id(), validCost());

      expect(view).toMatchObject({
        mode: 'flight',
        fromCityId: 'cairo',
        toCityId: 'paris',
        amount: 4200,
        currency: 'EUR',
        dayId: dayId(1),
      });
      expect(itinerariesService.lockDayForWrite).toHaveBeenCalledWith(
        itinerary,
        dayId(1),
        FAKE_SESSION,
      );
    });

    it('allows a city outside the itinerary countries (home city)', async () => {
      // london (GB) is not in ['EG', 'FR'] but is a seeded city.
      await expect(
        transports.create(user, id(), { ...validCost(), toCityId: 'london' }),
      ).resolves.toMatchObject({ toCityId: 'london' });
    });

    it.each([
      ['the same city twice', { toCityId: 'cairo' }, 'must be different'],
      ['an unknown city', { toCityId: 'atlantis' }, 'Unknown city: atlantis'],
      ['an unsupported currency', { currency: 'USD' }, 'Unsupported currency'],
    ])('rejects %s with 400', async (_label, override, message) => {
      await expect(
        transports.create(user, id(), { ...validCost(), ...override }),
      ).rejects.toThrow(message);
      expect(transportModel.create).not.toHaveBeenCalled();
    });

    it('returns 404 for a day of another itinerary', async () => {
      await expect(
        transports.create(user, id(), {
          ...validCost(),
          dayId: new Types.ObjectId().toString(),
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    describe('update', () => {
      let cost: TransportCostDocument;
      let save: jest.SpyInstance;

      beforeEach(() => {
        cost = TestTransport.hydrate({
          _id: new Types.ObjectId(),
          __v: 0,
          ownerId: itinerary.ownerId,
          itineraryId: itinerary._id,
          dayId: itinerary.days[0]._id,
          mode: 'train',
          fromCityId: 'cairo',
          toCityId: 'paris',
          amount: 100,
          currency: 'EGP',
          note: '',
        });
        save = jest.spyOn(cost, 'save').mockResolvedValue(cost);
        transportModel.findOne.mockReturnValue(mockQuery(cost));
      });

      it('checks the route as it will be after the edit', async () => {
        // Only toCityId sent; combined with the stored fromCityId it would
        // be cairo -> cairo.
        await expect(
          transports.update(user, cost._id.toString(), { toCityId: 'cairo' }),
        ).rejects.toThrow('must be different');
        expect(save).not.toHaveBeenCalled();
      });

      it('keeps the day without a transaction when dayId is unchanged', async () => {
        await transports.update(user, cost._id.toString(), { amount: 5 });
        expect(connection.transaction).not.toHaveBeenCalled();
        expect(save).toHaveBeenCalledWith({ session: undefined });
      });

      it('moving to another day re-checks that day in a transaction', async () => {
        const view = await transports.update(user, cost._id.toString(), {
          dayId: dayId(1),
        });
        expect(view.dayId).toBe(dayId(1));
        expect(itinerariesService.lockDayForWrite).toHaveBeenCalledWith(
          itinerary,
          dayId(1),
          FAKE_SESSION,
        );
        expect(save).toHaveBeenCalledWith({ session: FAKE_SESSION });
      });

      it('moving to a day of another itinerary is 404', async () => {
        await expect(
          transports.update(user, cost._id.toString(), {
            dayId: new Types.ObjectId().toString(),
          }),
        ).rejects.toBeInstanceOf(NotFoundException);
        expect(save).not.toHaveBeenCalled();
      });

      it('turns a VersionError into 409', async () => {
        save.mockRejectedValue(
          new MongooseError.VersionError(cost, 0, ['amount']),
        );
        await expect(
          transports.update(user, cost._id.toString(), { amount: 5 }),
        ).rejects.toBeInstanceOf(ConflictException);
      });
    });
  });
});
