import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Error as MongooseError, Types } from 'mongoose';

import { UserRole } from '../users/schemas/user.schema';
import { AuthenticatedUser } from './auth/authenticated-user';
import { ItinerariesService, PAGE_SIZE } from './itineraries.service';
import { Itinerary, ItineraryVisibility } from './schemas/itinerary.schema';
import {
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
} from './schemas/reference-data.schema';

interface MockQuery<T> {
  select: jest.Mock<MockQuery<T>>;
  sort: jest.Mock<MockQuery<T>>;
  skip: jest.Mock<MockQuery<T>>;
  limit: jest.Mock<MockQuery<T>>;
  lean: jest.Mock<MockQuery<T>>;
  exec: jest.Mock<Promise<T>>;
}

/** Mimics a Mongoose query: chainable, resolved by exec(). */
function query<T>(result: T): MockQuery<T> {
  const q = {} as MockQuery<T>;
  q.select = jest.fn(() => q);
  q.sort = jest.fn(() => q);
  q.skip = jest.fn(() => q);
  q.limit = jest.fn(() => q);
  q.lean = jest.fn(() => q);
  q.exec = jest.fn(() => Promise.resolve(result));
  return q;
}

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

describe('ItinerariesService', () => {
  let service: ItinerariesService;
  const itineraryModel = {
    create: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    countDocuments: jest.fn(),
    deleteOne: jest.fn(),
  };
  const countryModel = { find: jest.fn() };
  const cityModel = { find: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ItinerariesService,
        { provide: `${Itinerary.name}Model`, useValue: itineraryModel },
        { provide: `${ITINERARY_COUNTRY_MODEL}Model`, useValue: countryModel },
        { provide: `${ITINERARY_CITY_MODEL}Model`, useValue: cityModel },
      ],
    }).compile();
    service = moduleRef.get(ItinerariesService);
  });

  describe('create (ITN-01)', () => {
    it('creates a private itinerary owned by the current user', async () => {
      countryModel.find.mockReturnValue(
        query([{ code: 'EG' }, { code: 'FR' }]),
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
      countryModel.find.mockReturnValue(query([{ code: 'EG' }]));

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
      const findQuery = query([makeDoc()]);
      itineraryModel.find.mockReturnValue(findQuery);
      itineraryModel.countDocuments.mockReturnValue(query(11));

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
      itineraryModel.findOne.mockReturnValue(query(null));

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
      itineraryModel.findOne.mockReturnValue(query(doc));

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
      itineraryModel.findOne.mockReturnValue(query(doc));
      countryModel.find.mockReturnValue(query([{ code: 'EG' }]));
      cityModel.find.mockReturnValue(
        query([{ city_id: 'paris', name: 'Paris', country_code: 'FR' }]),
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
      itineraryModel.findOne.mockReturnValue(query(doc));

      await expect(
        service.update(user, doc._id.toString(), { title: 'x' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('remove (ITN-01)', () => {
    it('deletes only within the owner scope', async () => {
      itineraryModel.deleteOne.mockReturnValue(query({ deletedCount: 1 }));
      const id = new Types.ObjectId().toString();

      await service.remove(user, id);

      const filter = firstArg(itineraryModel.deleteOne);
      expect(filter._id).toBe(id);
      expect(filter.ownerId.toString()).toBe(user.userId);
    });

    it('returns 404 when nothing was deleted', async () => {
      itineraryModel.deleteOne.mockReturnValue(query({ deletedCount: 0 }));

      await expect(
        service.remove(user, new Types.ObjectId().toString()),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
