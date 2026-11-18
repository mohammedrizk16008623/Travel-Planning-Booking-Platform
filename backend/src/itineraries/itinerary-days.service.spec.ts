import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { model, Types } from 'mongoose';

import { UserRole } from '../users/schemas/user.schema';
import { AuthenticatedUser } from './auth/authenticated-user';
import { ItinerariesService } from './itineraries.service';
import { ItineraryCascadeService } from './itinerary-cascade.service';
import { ItineraryDaysService } from './itinerary-days.service';
import { toItineraryDetail } from './itinerary-view';
import {
  Itinerary,
  ItineraryDocument,
  ItinerarySchema,
  MAX_ITINERARY_DAYS,
} from './schemas/itinerary.schema';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
} from './schemas/reference-data.schema';
import { FAKE_SESSION, fakeConnection } from './testing/fake-transaction';
import { mockQuery } from './testing/mock-query';

/**
 * Uses REAL Mongoose documents built in memory (no database), so splice,
 * pull and days.id() are Mongoose's own behaviour, not a hand-written fake.
 * Only loading (getOwnedOrThrow), saving and the city lookup are mocked.
 */
const TestItinerary = model<Itinerary>('ItineraryDaysSpec', ItinerarySchema);

const CITIES: Record<
  string,
  { city_id: string; name: string; country_code: string }
> = {
  cairo: { city_id: 'cairo', name: 'Cairo', country_code: 'EG' },
  paris: { city_id: 'paris', name: 'Paris', country_code: 'FR' },
  tokyo: { city_id: 'tokyo', name: 'Tokyo', country_code: 'JP' },
};

const user: AuthenticatedUser = {
  userId: new Types.ObjectId().toString(),
  name: 'Yassin',
  role: UserRole.USER,
};

function makeItinerary(cityIds: string[]): ItineraryDocument {
  return TestItinerary.hydrate({
    _id: new Types.ObjectId(),
    __v: 0,
    ownerId: new Types.ObjectId(user.userId),
    title: 'Trip',
    countries: ['EG', 'FR'],
    startDate: new Date('2026-12-01T00:00:00.000Z'),
    visibility: 'private',
    isHidden: false,
    days: cityIds.map((cityId) => ({
      _id: new Types.ObjectId(),
      cityId,
      notes: '',
    })),
    clonedFrom: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

describe('ItineraryDaysService', () => {
  let service: ItineraryDaysService;
  let itinerary: ItineraryDocument;

  const itinerariesService = {
    getOwnedOrThrow: jest.fn(),
    saveOrConflict: jest.fn(),
    // The real view builder, without loading activities from a database.
    buildDetail: jest.fn((it: ItineraryDocument) =>
      Promise.resolve(toItineraryDetail(it)),
    ),
  };
  const connection = fakeConnection();
  const cascade = {
    deleteForDay: jest.fn(() => Promise.resolve(['day-image.jpg'])),
    removeFiles: jest.fn(() => Promise.resolve()),
  };
  const cityModel = {
    findOne: jest.fn((filter: { city_id: string }) =>
      mockQuery(CITIES[filter.city_id] ?? null),
    ),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ItineraryDaysService,
        { provide: ItinerariesService, useValue: itinerariesService },
        { provide: `${ITINERARY_AIRPORT_MODEL}Model`, useValue: {} },
        { provide: `${ITINERARY_CITY_MODEL}Model`, useValue: cityModel },
        { provide: getConnectionToken(), useValue: connection },
        { provide: ItineraryCascadeService, useValue: cascade },
      ],
    }).compile();
    service = moduleRef.get(ItineraryDaysService);

    itinerary = makeItinerary(['cairo', 'cairo', 'paris']);
    itinerariesService.getOwnedOrThrow.mockResolvedValue(itinerary);
    itinerariesService.saveOrConflict.mockResolvedValue(undefined);
  });

  const id = () => itinerary._id.toString();
  const dayId = (index: number) => itinerary.days[index]._id.toString();
  const cityOrder = () => itinerary.days.map((day) => day.cityId);

  describe('addDay (ITN-05)', () => {
    it('appends at the end by default with derived number and date', async () => {
      const result = await service.addDay(user, id(), { cityId: 'paris' });

      expect(cityOrder()).toEqual(['cairo', 'cairo', 'paris', 'paris']);
      expect(result.days[3]).toMatchObject({
        dayNumber: 4,
        date: '2026-12-04',
        cityId: 'paris',
        notes: '',
      });
      expect(result.days[3].id).toMatch(/^[a-f0-9]{24}$/);
      expect(itinerariesService.saveOrConflict).toHaveBeenCalledWith(itinerary);
    });

    it('inserts at a position and shifts later days', async () => {
      const oldFirst = dayId(0);
      const result = await service.addDay(user, id(), {
        cityId: 'paris',
        notes: 'Start in Paris',
        position: 1,
      });

      expect(cityOrder()).toEqual(['paris', 'cairo', 'cairo', 'paris']);
      expect(result.days[0]).toMatchObject({
        dayNumber: 1,
        notes: 'Start in Paris',
      });
      // The previous first day keeps its id but is now day 2, one day later.
      expect(result.days[1]).toMatchObject({
        id: oldFirst,
        dayNumber: 2,
        date: '2026-12-02',
      });
    });

    it('accepts position n+1 and rejects n+2', async () => {
      await service.addDay(user, id(), { cityId: 'cairo', position: 4 });
      expect(cityOrder()).toHaveLength(4);

      await expect(
        service.addDay(user, id(), { cityId: 'cairo', position: 6 }),
      ).rejects.toThrow(
        new BadRequestException('position must be between 1 and 5'),
      );
    });

    it('allows day 60 and rejects day 61 with 409', async () => {
      itinerary = makeItinerary(
        new Array<string>(MAX_ITINERARY_DAYS - 1).fill('cairo'),
      );
      itinerariesService.getOwnedOrThrow.mockResolvedValue(itinerary);

      await service.addDay(user, id(), { cityId: 'cairo' });
      expect(itinerary.days).toHaveLength(60);

      await expect(
        service.addDay(user, id(), { cityId: 'cairo' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(itinerary.days).toHaveLength(60);
      expect(itinerariesService.saveOrConflict).toHaveBeenCalledTimes(1);
    });

    it('rejects an unknown city with 400', async () => {
      await expect(
        service.addDay(user, id(), { cityId: 'atlantis' }),
      ).rejects.toThrow(new BadRequestException('Unknown city: atlantis'));
      expect(itinerariesService.saveOrConflict).not.toHaveBeenCalled();
    });

    it("rejects a city outside the itinerary's countries with 409", async () => {
      await expect(
        service.addDay(user, id(), { cityId: 'tokyo' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(cityOrder()).toEqual(['cairo', 'cairo', 'paris']);
    });

    it('propagates a concurrent-edit conflict from saving', async () => {
      itinerariesService.saveOrConflict.mockRejectedValue(
        new ConflictException('changed by another request'),
      );
      await expect(
        service.addDay(user, id(), { cityId: 'cairo' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('updateDay (ITN-05)', () => {
    it('changes city and notes of the given day', async () => {
      const result = await service.updateDay(user, id(), dayId(0), {
        cityId: 'paris',
        notes: 'Changed',
      });

      expect(result.days[0]).toMatchObject({
        cityId: 'paris',
        notes: 'Changed',
      });
      expect(itinerariesService.saveOrConflict).toHaveBeenCalled();
    });

    it('clears notes with an empty string', async () => {
      itinerary.days[1].notes = 'old';
      const result = await service.updateDay(user, id(), dayId(1), {
        notes: '',
      });
      expect(result.days[1].notes).toBe('');
    });

    it('rejects an empty update with 400 without loading anything', async () => {
      await expect(service.updateDay(user, id(), dayId(0), {})).rejects.toThrow(
        new BadRequestException('Nothing to update'),
      );
      expect(itinerariesService.getOwnedOrThrow).not.toHaveBeenCalled();
    });

    it('returns 404 for a day of another itinerary', async () => {
      const otherDay = makeItinerary(['cairo']).days[0]._id.toString();
      await expect(
        service.updateDay(user, id(), otherDay, { notes: 'x' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('validates the new city', async () => {
      await expect(
        service.updateDay(user, id(), dayId(0), { cityId: 'tokyo' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(itinerary.days[0].cityId).toBe('cairo');
    });
  });

  describe('removeDay (ITN-07)', () => {
    it('removes a middle day; later days are renumbered and re-dated', async () => {
      const lastId = dayId(2);
      const result = await service.removeDay(user, id(), dayId(1));

      expect(result.days).toHaveLength(2);
      expect(result.days[1]).toMatchObject({
        id: lastId,
        dayNumber: 2,
        date: '2026-12-02',
        cityId: 'paris',
      });
      expect(result.cityGroups.map((g) => g.dayCount)).toEqual([1, 1]);
    });

    it('can remove the only day', async () => {
      itinerary = makeItinerary(['cairo']);
      itinerariesService.getOwnedOrThrow.mockResolvedValue(itinerary);

      const result = await service.removeDay(user, id(), dayId(0));
      expect(result).toMatchObject({ dayCount: 0, endDate: null, days: [] });
    });

    it('returns 404 for an unknown day and saves nothing', async () => {
      await expect(
        service.removeDay(user, id(), new Types.ObjectId().toString()),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(itinerariesService.saveOrConflict).not.toHaveBeenCalled();
      expect(cascade.deleteForDay).not.toHaveBeenCalled();
    });

    it("saves the day removal and deletes the day's activities in ONE transaction", async () => {
      const removed = itinerary.days[1]._id;
      await service.removeDay(user, id(), removed.toString());

      expect(connection.transaction).toHaveBeenCalledTimes(1);
      expect(itinerariesService.saveOrConflict).toHaveBeenCalledWith(
        itinerary,
        FAKE_SESSION,
      );
      expect(cascade.deleteForDay).toHaveBeenCalledWith(
        itinerary._id,
        removed,
        FAKE_SESSION,
      );
      // Files are deleted only after the transaction.
      expect(cascade.removeFiles).toHaveBeenCalledWith(['day-image.jpg']);
    });

    it('deletes no files when the transaction fails (e.g. concurrent edit)', async () => {
      itinerariesService.saveOrConflict.mockRejectedValueOnce(
        new ConflictException('changed by another request'),
      );

      await expect(
        service.removeDay(user, id(), dayId(0)),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(cascade.removeFiles).not.toHaveBeenCalled();
    });
  });

  describe('reorderDay (ITN-08)', () => {
    it('moves the last day to the front, keeping every day id', async () => {
      const ids = [dayId(0), dayId(1), dayId(2)];
      const result = await service.reorderDay(user, id(), {
        dayId: ids[2],
        newPosition: 1,
      });

      expect(result.days.map((d) => d.id)).toEqual([ids[2], ids[0], ids[1]]);
      expect(result.days.map((d) => d.date)).toEqual([
        '2026-12-01',
        '2026-12-02',
        '2026-12-03',
      ]);
      // Groups recalculated: paris | cairo x2
      expect(result.cityGroups.map((g) => [g.cityId, g.dayCount])).toEqual([
        ['paris', 1],
        ['cairo', 2],
      ]);
    });

    it('moves the first day to the end', async () => {
      await service.reorderDay(user, id(), { dayId: dayId(0), newPosition: 3 });
      expect(cityOrder()).toEqual(['cairo', 'paris', 'cairo']);
    });

    it('does nothing (and saves nothing) when the position is unchanged', async () => {
      await service.reorderDay(user, id(), { dayId: dayId(1), newPosition: 2 });
      expect(cityOrder()).toEqual(['cairo', 'cairo', 'paris']);
      expect(itinerariesService.saveOrConflict).not.toHaveBeenCalled();
    });

    it('rejects a position past the last day with 400', async () => {
      await expect(
        service.reorderDay(user, id(), { dayId: dayId(0), newPosition: 4 }),
      ).rejects.toThrow(
        new BadRequestException('newPosition must be between 1 and 3'),
      );
    });

    it('returns 404 for a day of another itinerary', async () => {
      const otherDay = makeItinerary(['cairo']).days[0]._id.toString();
      await expect(
        service.reorderDay(user, id(), { dayId: otherDay, newPosition: 1 }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
