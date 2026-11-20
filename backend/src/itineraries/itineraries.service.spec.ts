import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Error as MongooseError, Types } from 'mongoose';

import { UserRole } from '../users/schemas/user.schema';
import { AuthenticatedUser } from './auth/authenticated-user';
import { ItinerariesService, PAGE_SIZE } from './itineraries.service';
import { ItineraryCascadeService } from './itinerary-cascade.service';
import { Activity } from './schemas/activity.schema';
import { BudgetEntry } from './schemas/budget-entry.schema';
import { TransportCost } from './schemas/transport-cost.schema';
import { Itinerary, ItineraryVisibility } from './schemas/itinerary.schema';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
} from './schemas/reference-data.schema';
import { FAKE_SESSION, fakeConnection } from './testing/fake-transaction';
import { mockQuery } from './testing/mock-query';
import { ItineraryBooking } from './schemas/itinerary-booking.schema';

/** Shape of the filter / document passed to a mocked model method. */
interface CallArg {
  _id?: unknown;
  ownerId: Types.ObjectId;
  startDate?: Date;
}

/** First argument of the first call to a mocked model method. */
function firstArg(mock: jest.Mock): CallArg {
  const calls = mock.mock.calls as CallArg[][];
  return calls[0][0];
}

const user: AuthenticatedUser = {
  userId: new Types.ObjectId().toString(),
  name: 'Yassin',
  role: UserRole.USER,
};

function makeDoc(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    _id: new Types.ObjectId(),
    ownerId: new Types.ObjectId(user.userId),
    title: 'Trip',
    countries: ['EG'],
    startDate: new Date('2026-12-01T00:00:00.000Z'),
    visibility: ItineraryVisibility.PRIVATE,
    isHidden: false,
    days: [] as { _id: Types.ObjectId; cityId: string; notes: string }[],
    clonedFrom: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    save: jest.fn(() => Promise.resolve()),
    ...overrides,
  };
}

/** ITN-27 booking links: none in these tests. */
const bookingLinkModelMock = {
  find: jest.fn(() => mockQuery([])),
  deleteMany: jest.fn(() => mockQuery({ deletedCount: 0 })),
};

describe('ItinerariesService', () => {
  let service: ItinerariesService;
  const itineraryModel = {
    create: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    countDocuments: jest.fn(),
    deleteOne: jest.fn(),
    updateOne: jest.fn(),
  };
  const countryModel = { find: jest.fn() };
  const cityModel = { find: jest.fn() };
  const activityModel = { find: jest.fn(() => mockQuery([])) };
  const connection = fakeConnection();
  const cascade = {
    deleteForItinerary: jest.fn(() => Promise.resolve(['a.jpg', 'b.png'])),
    removeFiles: jest.fn(() => Promise.resolve()),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ItinerariesService,
        { provide: `${Itinerary.name}Model`, useValue: itineraryModel },
        { provide: `${ITINERARY_COUNTRY_MODEL}Model`, useValue: countryModel },
        { provide: `${ITINERARY_AIRPORT_MODEL}Model`, useValue: {} },
        { provide: `${ITINERARY_CITY_MODEL}Model`, useValue: cityModel },
        { provide: `${Activity.name}Model`, useValue: activityModel },
        {
          provide: `${BudgetEntry.name}Model`,
          useValue: { find: jest.fn(() => mockQuery([])) },
        },
        {
          provide: `${ItineraryBooking.name}Model`,
          useValue: bookingLinkModelMock,
        },
        {
          provide: `${TransportCost.name}Model`,
          useValue: { find: jest.fn(() => mockQuery([])) },
        },
        { provide: getConnectionToken(), useValue: connection },
        { provide: ItineraryCascadeService, useValue: cascade },
      ],
    }).compile();
    service = moduleRef.get(ItinerariesService);
  });

  describe('create (ITN-01)', () => {
    it('creates a private itinerary owned by the current user', async () => {
      countryModel.find.mockReturnValue(
        mockQuery([{ code: 'EG' }, { code: 'FR' }]),
      );
      itineraryModel.create.mockImplementation(
        (data: Record<string, unknown>) => Promise.resolve(makeDoc(data)),
      );

      const result = await service.create(user, {
        title: 'Trip',
        countries: ['EG', 'FR'],
        startDate: '2026-12-01',
      });

      const saved = firstArg(itineraryModel.create);
      expect(saved.ownerId.toString()).toBe(user.userId);
      expect(saved.startDate?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
      expect(saved).not.toHaveProperty('visibility'); // schema default: private
      expect(result.visibility).toBe(ItineraryVisibility.PRIVATE);
    });

    it('rejects country codes that are not in the seeded list', async () => {
      countryModel.find.mockReturnValue(mockQuery([{ code: 'EG' }]));

      await expect(
        service.create(user, {
          title: 'Trip',
          countries: ['EG', 'ZZ'],
          startDate: '2026-12-01',
        }),
      ).rejects.toThrow(new BadRequestException('Unknown country code(s): ZZ'));
      expect(itineraryModel.create).not.toHaveBeenCalled();
    });
  });

  describe('findMine (ITN-03)', () => {
    it('only queries the owner, newest update first, 10 per page', async () => {
      const findQuery = mockQuery([makeDoc()]);
      itineraryModel.find.mockReturnValue(findQuery);
      itineraryModel.countDocuments.mockReturnValue(mockQuery(11));

      const result = await service.findMine(user, { page: 2 });

      const filter = firstArg(itineraryModel.find);
      expect(filter.ownerId.toString()).toBe(user.userId);
      expect(findQuery.sort).toHaveBeenCalledWith({ updatedAt: -1, _id: -1 });
      expect(findQuery.skip).toHaveBeenCalledWith(PAGE_SIZE);
      expect(findQuery.limit).toHaveBeenCalledWith(PAGE_SIZE);
      expect(result).toMatchObject({ page: 2, total: 11, totalPages: 2 });
    });
  });

  describe('ownership', () => {
    it('returns 404 when the itinerary is missing or owned by someone else', async () => {
      itineraryModel.findOne.mockReturnValue(mockQuery(null));

      await expect(
        service.findOneOwned(user, new Types.ObjectId().toString()),
      ).rejects.toBeInstanceOf(NotFoundException);

      const filter = firstArg(itineraryModel.findOne);
      expect(filter.ownerId.toString()).toBe(user.userId);
    });
  });

  describe('update (ITN-01, ITN-20)', () => {
    it('updates fields and visibility, then saves', async () => {
      const doc = makeDoc();
      itineraryModel.findOne.mockReturnValue(mockQuery(doc));

      const result = await service.update(user, doc._id.toString(), {
        title: 'New title',
        startDate: '2027-01-05',
        visibility: ItineraryVisibility.PUBLIC,
      });

      expect(doc.save).toHaveBeenCalled();
      expect(result).toMatchObject({
        title: 'New title',
        startDate: '2027-01-05',
        visibility: ItineraryVisibility.PUBLIC,
      });
    });

    it('refuses to remove a country that a day still uses', async () => {
      const doc = makeDoc({
        countries: ['EG', 'FR'],
        days: [{ _id: new Types.ObjectId(), cityId: 'paris', notes: '' }],
      });
      itineraryModel.findOne.mockReturnValue(mockQuery(doc));
      countryModel.find.mockReturnValue(mockQuery([{ code: 'EG' }]));
      cityModel.find.mockReturnValue(
        mockQuery([{ city_id: 'paris', name: 'Paris', country_code: 'FR' }]),
      );

      await expect(
        service.update(user, doc._id.toString(), { countries: ['EG'] }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(doc.save).not.toHaveBeenCalled();
    });

    it('turns a concurrent-edit VersionError into 409', async () => {
      const doc = makeDoc();
      doc.save.mockRejectedValue(
        new MongooseError.VersionError({ _doc: doc } as never, 0, ['title']),
      );
      itineraryModel.findOne.mockReturnValue(mockQuery(doc));

      await expect(
        service.update(user, doc._id.toString(), { title: 'x' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('remove (ITN-01)', () => {
    it('deletes within the owner scope, inside a transaction', async () => {
      const deleteQuery = mockQuery({ deletedCount: 1 });
      itineraryModel.deleteOne.mockReturnValue(deleteQuery);
      const id = new Types.ObjectId().toString();

      await service.remove(user, id);

      const filter = firstArg(itineraryModel.deleteOne);
      expect(String(filter._id)).toBe(id);
      expect(filter.ownerId.toString()).toBe(user.userId);
      expect(connection.transaction).toHaveBeenCalledTimes(1);
      expect(deleteQuery.session).toHaveBeenCalledWith(FAKE_SESSION);
    });

    it('deletes the activities in the same transaction, then the files', async () => {
      itineraryModel.deleteOne.mockReturnValue(mockQuery({ deletedCount: 1 }));
      const id = new Types.ObjectId().toString();

      await service.remove(user, id);

      expect(cascade.deleteForItinerary).toHaveBeenCalledWith(
        new Types.ObjectId(id),
        FAKE_SESSION,
      );
      expect(cascade.removeFiles).toHaveBeenCalledWith(['a.jpg', 'b.png']);
    });

    it('returns 404 when nothing was deleted, and deletes nothing else', async () => {
      itineraryModel.deleteOne.mockReturnValue(mockQuery({ deletedCount: 0 }));

      await expect(
        service.remove(user, new Types.ObjectId().toString()),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(cascade.deleteForItinerary).not.toHaveBeenCalled();
      expect(cascade.removeFiles).not.toHaveBeenCalled();
    });

    it('does not delete files if the transaction fails', async () => {
      itineraryModel.deleteOne.mockReturnValue(mockQuery({ deletedCount: 1 }));
      cascade.deleteForItinerary.mockRejectedValueOnce(new Error('db down'));

      await expect(
        service.remove(user, new Types.ObjectId().toString()),
      ).rejects.toThrow('db down');
      expect(cascade.removeFiles).not.toHaveBeenCalled();
    });
  });

  describe('lockDayForWrite (shared protection against orphans)', () => {
    const doc = () =>
      ({
        _id: new Types.ObjectId(),
        ownerId: new Types.ObjectId(user.userId),
      }) as never;

    it('touches the itinerary only if the day still exists, in the session', async () => {
      itineraryModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 1 }));
      const dayId = new Types.ObjectId().toString();

      await service.lockDayForWrite(doc(), dayId, FAKE_SESSION);

      const [filter, update, options] = itineraryModel.updateOne.mock
        .calls[0] as [
        Record<string, unknown>,
        { $set: { updatedAt: Date } },
        { session: unknown; timestamps: boolean },
      ];
      expect(filter['days._id']).toBe(dayId);
      expect(update.$set.updatedAt).toBeInstanceOf(Date);
      expect(options).toEqual({ session: FAKE_SESSION, timestamps: false });
    });

    it('throws 404 when the day is gone', async () => {
      itineraryModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 0 }));
      await expect(
        service.lockDayForWrite(
          doc(),
          new Types.ObjectId().toString(),
          FAKE_SESSION,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
