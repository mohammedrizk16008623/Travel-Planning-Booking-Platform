import { BadRequestException, NotFoundException } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';

import { User, UserRole } from '../users/schemas/user.schema';
import { AuthenticatedUser } from './auth/authenticated-user';
import { ItinerariesService } from './itineraries.service';
import { toItineraryDetail } from './itinerary-view';
import { PublicItinerariesService } from './public-itineraries.service';
import { ReferenceDataService } from './reference-data.service';
import { Activity } from './schemas/activity.schema';
import { BudgetEntry } from './schemas/budget-entry.schema';
import { Itinerary } from './schemas/itinerary.schema';
import { TransportCost } from './schemas/transport-cost.schema';
import { ImageStorageService } from './storage/image-storage.service';
import { FAKE_SESSION, fakeConnection } from './testing/fake-transaction';
import { mockQuery } from './testing/mock-query';
import { ItineraryBooking } from './schemas/itinerary-booking.schema';

const cloner: AuthenticatedUser = {
  userId: new Types.ObjectId().toString(),
  name: 'Cloner',
  role: UserRole.USER,
};

type Filter = { $and: Record<string, unknown>[] };

/** ITN-27 booking links: none in these tests. */
const bookingLinkModelMock = {
  find: jest.fn(() => mockQuery([])),
  deleteMany: jest.fn(() => mockQuery({ deletedCount: 0 })),
};

describe('PublicItinerariesService (ITN-20, ITN-21)', () => {
  let service: PublicItinerariesService;

  const itineraryModel = {
    find: jest.fn(),
    findOne: jest.fn(),
    countDocuments: jest.fn(),
    create: jest.fn(),
  };
  const activityModel = { find: jest.fn(), insertMany: jest.fn() };
  const budgetModel = { find: jest.fn(), insertMany: jest.fn() };
  const transportModel = { find: jest.fn(), insertMany: jest.fn() };
  const userModel = { findById: jest.fn(), distinct: jest.fn() };
  const connection = fakeConnection();
  const referenceData = { findLocationsMatching: jest.fn() };
  const imageStorage = { duplicate: jest.fn(), remove: jest.fn() };
  const itinerariesService = { buildDetail: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        PublicItinerariesService,
        { provide: `${Itinerary.name}Model`, useValue: itineraryModel },
        { provide: `${Activity.name}Model`, useValue: activityModel },
        { provide: `${BudgetEntry.name}Model`, useValue: budgetModel },
        {
          provide: `${ItineraryBooking.name}Model`,
          useValue: bookingLinkModelMock,
        },
        { provide: `${TransportCost.name}Model`, useValue: transportModel },
        { provide: `${User.name}Model`, useValue: userModel },
        { provide: getConnectionToken(), useValue: connection },
        { provide: ReferenceDataService, useValue: referenceData },
        { provide: ImageStorageService, useValue: imageStorage },
        { provide: ItinerariesService, useValue: itinerariesService },
      ],
    }).compile();
    service = moduleRef.get(PublicItinerariesService);

    itineraryModel.find.mockReturnValue(mockQuery([]));
    itineraryModel.countDocuments.mockReturnValue(mockQuery(0));
    userModel.findById.mockReturnValue(mockQuery({ name: 'Original Author' }));
    userModel.distinct.mockReturnValue(mockQuery([]));
    imageStorage.remove.mockResolvedValue(undefined);
  });

  const searchFilter = () => {
    const [filter] = itineraryModel.find.mock.calls[0] as [Filter];
    return filter;
  };

  describe('search', () => {
    it('ALWAYS restricts to public, non-hidden itineraries', async () => {
      await service.search({ page: 1 });
      expect(searchFilter().$and[0]).toEqual({
        visibility: 'public',
        isHidden: false,
      });
    });

    it('keyword matches the title, a matching country or a matching city', async () => {
      referenceData.findLocationsMatching.mockResolvedValue({
        countryCodes: ['FR'],
        cityIds: ['paris'],
      });

      await service.search({ q: 'par', page: 1 });

      const or = (searchFilter().$and[1] as { $or: Record<string, unknown>[] })
        .$or;
      expect((or[0].title as RegExp).test('A week in PARIS')).toBe(true);
      expect(or[1]).toEqual({ countries: { $in: ['FR'] } });
      expect(or[2]).toEqual({ 'days.cityId': { $in: ['paris'] } });
    });

    it('treats regex characters in the keyword as plain text', async () => {
      referenceData.findLocationsMatching.mockResolvedValue({
        countryCodes: [],
        cityIds: [],
      });
      await service.search({ q: '.*', page: 1 });
      const or = (searchFilter().$and[1] as { $or: { title: RegExp }[] }).$or;
      expect(or[0].title.test('any title')).toBe(false);
      expect(or[0].title.test('weird .* title')).toBe(true);
    });

    it('applies country, city and duration filters together', async () => {
      await service.search({
        country: 'FR',
        city: 'paris',
        minDays: 3,
        maxDays: 7,
        page: 1,
      });
      expect(searchFilter().$and.slice(1, -1)).toEqual([
        { countries: 'FR' },
        { 'days.cityId': 'paris' },
        { $expr: { $gte: [{ $size: '$days' }, 3] } },
        { $expr: { $lte: [{ $size: '$days' }, 7] } },
      ]);
    });

    it("ACC-12: ALWAYS leaves out deactivated owners' itineraries", async () => {
      const deactivated = [new Types.ObjectId(), new Types.ObjectId()];
      userModel.distinct.mockReturnValue(mockQuery(deactivated));

      await service.search({ q: 'paris', page: 1 });

      expect(userModel.distinct).toHaveBeenCalledWith('_id', {
        status: 'deactivated',
      });
      expect(searchFilter().$and.at(-1)).toEqual({
        ownerId: { $nin: deactivated },
      });
      // The page count uses the same filter.
      expect(itineraryModel.countDocuments).toHaveBeenCalledWith(
        searchFilter(),
      );
    });

    it('rejects minDays > maxDays with 400', async () => {
      await expect(
        service.search({ minDays: 5, maxDays: 2, page: 1 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('pages 10 at a time, most recently updated first', async () => {
      const query = mockQuery([]);
      itineraryModel.find.mockReturnValue(query);
      itineraryModel.countDocuments.mockReturnValue(mockQuery(25));

      const result = await service.search({ page: 3 });

      expect(query.sort).toHaveBeenCalledWith({ updatedAt: -1, _id: -1 });
      expect(query.skip).toHaveBeenCalledWith(20);
      expect(result).toMatchObject({ page: 3, total: 25, totalPages: 3 });
    });
  });

  describe('findPublic', () => {
    it('only finds public, non-hidden itineraries (else 404)', async () => {
      itineraryModel.findOne.mockReturnValue(mockQuery(null));
      const id = new Types.ObjectId().toString();

      await expect(service.findPublic(id)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(itineraryModel.findOne).toHaveBeenCalledWith({
        _id: id,
        visibility: 'public',
        isHidden: false,
      });
    });

    it("ACC-12: a deactivated owner's itinerary is 404", async () => {
      itineraryModel.findOne.mockReturnValue(
        mockQuery({ _id: new Types.ObjectId(), ownerId: new Types.ObjectId() }),
      );
      userModel.findById.mockReturnValue(
        mockQuery({ name: 'Gone', status: 'deactivated' }),
      );

      await expect(
        service.findPublic(new Types.ObjectId().toString()),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('clone', () => {
    const sourceOwner = new Types.ObjectId();
    const day1 = new Types.ObjectId();
    const day2 = new Types.ObjectId();
    const source = {
      _id: new Types.ObjectId(),
      ownerId: sourceOwner,
      title: 'Egypt trip',
      countries: ['EG'],
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      visibility: 'public',
      isHidden: false,
      days: [
        { _id: day1, cityId: 'cairo', notes: 'arrive' },
        { _id: day2, cityId: 'cairo', notes: '' },
      ],
      clonedFrom: null,
    };
    const activityId = new Types.ObjectId();

    beforeEach(() => {
      itineraryModel.findOne.mockReturnValue(mockQuery(source));
      activityModel.find.mockReturnValue(
        mockQuery([
          {
            _id: activityId,
            dayId: day2,
            name: 'Museum',
            description: '',
            time: '10:00',
            cost: { amount: 100, currency: 'EGP' },
            images: [
              {
                _id: new Types.ObjectId(),
                fileName: 'orig-1.png',
                mimeType: 'image/png',
                size: 10,
              },
              {
                _id: new Types.ObjectId(),
                fileName: 'gone.png',
                mimeType: 'image/png',
                size: 10,
              },
            ],
          },
        ]),
      );
      budgetModel.find.mockReturnValue(
        mockQuery([
          {
            _id: new Types.ObjectId(),
            dayId: day1,
            category: 'food',
            amount: 5,
            currency: 'EGP',
            note: '',
          },
        ]),
      );
      transportModel.find.mockReturnValue(
        mockQuery([
          {
            _id: new Types.ObjectId(),
            dayId: day2,
            mode: 'train',
            fromCityId: 'cairo',
            toCityId: 'paris',
            amount: 50,
            currency: 'EUR',
            note: '',
          },
        ]),
      );
      imageStorage.duplicate.mockImplementation((name: string) =>
        Promise.resolve(name === 'gone.png' ? null : `copy-of-${name}`),
      );
      itineraryModel.create.mockImplementation(
        (docs: Record<string, unknown>[]) => Promise.resolve(docs),
      );
      activityModel.insertMany.mockResolvedValue([]);
      budgetModel.insertMany.mockResolvedValue([]);
      transportModel.insertMany.mockResolvedValue([]);
      itinerariesService.buildDetail.mockImplementation((doc) =>
        Promise.resolve(toItineraryDetail(doc as never)),
      );
    });

    const createdItinerary = () =>
      (itineraryModel.create.mock.calls[0] as [Record<string, never>[]])[0][0];

    it('creates a PRIVATE copy owned by the cloner, crediting the author', async () => {
      await service.clone(cloner, source._id.toString());

      const copy = createdItinerary() as unknown as {
        _id: Types.ObjectId;
        ownerId: Types.ObjectId;
        visibility: string;
        clonedFrom: {
          itineraryId: Types.ObjectId;
          authorId: Types.ObjectId;
          authorName: string;
        };
      };
      expect(copy.ownerId.toString()).toBe(cloner.userId);
      expect(copy.visibility).toBe('private');
      expect(copy._id.equals(source._id)).toBe(false);
      expect(copy.clonedFrom).toEqual({
        itineraryId: source._id,
        authorId: sourceOwner,
        authorName: 'Original Author',
      });
    });

    it('gives every day a NEW id and re-points all records to the matching new day', async () => {
      await service.clone(cloner, source._id.toString());

      const copy = createdItinerary() as unknown as {
        _id: Types.ObjectId;
        days: { _id: Types.ObjectId; cityId: string; notes: string }[];
      };
      const [newDay1, newDay2] = copy.days.map((d) => d._id);
      expect(newDay1.equals(day1) || newDay2.equals(day2)).toBe(false);
      expect(copy.days.map((d) => d.notes)).toEqual(['arrive', '']);

      const [activities] = activityModel.insertMany.mock.calls[0] as [
        {
          dayId: Types.ObjectId;
          itineraryId: Types.ObjectId;
          ownerId: Types.ObjectId;
          _id?: unknown;
        }[],
      ];
      const [budgets] = budgetModel.insertMany.mock.calls[0] as [
        { dayId: Types.ObjectId; itineraryId: Types.ObjectId }[],
      ];
      const [transport] = transportModel.insertMany.mock.calls[0] as [
        { dayId: Types.ObjectId; itineraryId: Types.ObjectId }[],
      ];
      // Activity and transport were on day 2, the budget entry on day 1.
      expect(activities[0].dayId.equals(newDay2)).toBe(true);
      expect(transport[0].dayId.equals(newDay2)).toBe(true);
      expect(budgets[0].dayId.equals(newDay1)).toBe(true);
      for (const record of [activities[0], budgets[0], transport[0]]) {
        expect(record.itineraryId.equals(copy._id)).toBe(true);
      }
      expect(activities[0].ownerId.toString()).toBe(cloner.userId);
      expect(activities[0]._id).toBeUndefined(); // a new id is generated
    });

    it('all inserts happen in ONE transaction', async () => {
      await service.clone(cloner, source._id.toString());

      expect(connection.transaction).toHaveBeenCalledTimes(1);
      const sessionOf = (mock: jest.Mock) =>
        (mock.mock.calls[0] as [unknown, { session: unknown }])[1].session;
      expect(sessionOf(itineraryModel.create)).toBe(FAKE_SESSION);
      expect(sessionOf(activityModel.insertMany)).toBe(FAKE_SESSION);
      expect(sessionOf(budgetModel.insertMany)).toBe(FAKE_SESSION);
      expect(sessionOf(transportModel.insertMany)).toBe(FAKE_SESSION);
    });

    it('copies image files (a missing source file is skipped)', async () => {
      await service.clone(cloner, source._id.toString());

      const [activities] = activityModel.insertMany.mock.calls[0] as [
        { images: { fileName: string }[] }[],
      ];
      expect(activities[0].images.map((i) => i.fileName)).toEqual([
        'copy-of-orig-1.png',
      ]);
    });

    it('if the transaction fails, the copied files are deleted again', async () => {
      budgetModel.insertMany.mockRejectedValue(new Error('db down'));

      await expect(
        service.clone(cloner, source._id.toString()),
      ).rejects.toThrow('db down');
      expect(imageStorage.remove).toHaveBeenCalledWith(['copy-of-orig-1.png']);
    });

    it('cannot clone a private, hidden or missing itinerary (404)', async () => {
      itineraryModel.findOne.mockReturnValue(mockQuery(null));
      await expect(
        service.clone(cloner, source._id.toString()),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(itineraryModel.findOne).toHaveBeenCalledWith({
        _id: source._id.toString(),
        visibility: 'public',
        isHidden: false,
      });
      expect(imageStorage.duplicate).not.toHaveBeenCalled();
    });

    it("ACC-12: cannot clone a deactivated owner's itinerary (404)", async () => {
      itineraryModel.findOne.mockReturnValue(mockQuery(source));
      userModel.findById.mockReturnValue(
        mockQuery({ name: 'Gone', status: 'deactivated' }),
      );

      await expect(
        service.clone(cloner, source._id.toString()),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(imageStorage.duplicate).not.toHaveBeenCalled();
      expect(itineraryModel.create).not.toHaveBeenCalled();
    });
  });
});
