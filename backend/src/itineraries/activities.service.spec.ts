import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { Error as MongooseError, model, Types } from 'mongoose';

import { UserRole } from '../users/schemas/user.schema';
import { ActivitiesService } from './activities.service';
import { AuthenticatedUser } from './auth/authenticated-user';
import { ItinerariesService } from './itineraries.service';
import { ItineraryCascadeService } from './itinerary-cascade.service';
import {
  Activity,
  ActivityDocument,
  ActivitySchema,
} from './schemas/activity.schema';
import {
  Itinerary,
  ItineraryDocument,
  ItinerarySchema,
} from './schemas/itinerary.schema';
import { ReferenceDataService } from './reference-data.service';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
} from './schemas/reference-data.schema';
import { ImageStorageService } from './storage/image-storage.service';
import { UploadedImageFile } from './storage/uploaded-image-file';
import { FAKE_SESSION, fakeConnection } from './testing/fake-transaction';
import { GIF_HEADER, PNG_HEADER } from './testing/image-fixtures';
import { mockQuery } from './testing/mock-query';

/**
 * ActivitiesService with REAL in-memory Mongoose documents; database calls
 * and file storage are mocked.
 */
const TestItinerary = model<Itinerary>(
  'ActivitiesSpecItinerary',
  ItinerarySchema,
);
const TestActivity = model<Activity>('ActivitiesSpecActivity', ActivitySchema);

const user: AuthenticatedUser = {
  userId: new Types.ObjectId().toString(),
  name: 'Yassin',
  role: UserRole.USER,
};

function makeItinerary(): ItineraryDocument {
  return TestItinerary.hydrate({
    _id: new Types.ObjectId(),
    __v: 0,
    ownerId: new Types.ObjectId(user.userId),
    title: 'Trip',
    countries: ['EG'],
    startDate: new Date('2026-12-01T00:00:00.000Z'),
    visibility: 'private',
    isHidden: false,
    days: [{ _id: new Types.ObjectId(), cityId: 'cairo', notes: '' }],
    clonedFrom: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

function makeActivity(imageCount = 0): ActivityDocument {
  return TestActivity.hydrate({
    _id: new Types.ObjectId(),
    __v: 0,
    ownerId: new Types.ObjectId(user.userId),
    itineraryId: new Types.ObjectId(),
    dayId: new Types.ObjectId(),
    name: 'Museum',
    description: 'desc',
    time: '10:00',
    cost: { amount: 100, currency: 'EGP' },
    images: Array.from({ length: imageCount }, (_, i) => ({
      _id: new Types.ObjectId(),
      fileName: `00000000-0000-4000-8000-00000000000${i}.png`,
      mimeType: 'image/png',
      size: 10,
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

function file(buffer: Buffer): UploadedImageFile {
  return {
    buffer,
    size: buffer.length,
    mimetype: 'image/png',
    originalname: 'photo.png',
  };
}

describe('ActivitiesService', () => {
  let service: ActivitiesService;
  let itinerary: ItineraryDocument;

  const activityModel = {
    create: jest.fn(),
    findOne: jest.fn(),
    findOneAndDelete: jest.fn(),
    updateOne: jest.fn(),
    exists: jest.fn(),
  };
  const countryModel = {
    distinct: jest.fn(() => mockQuery(['EGP', 'EUR', 'USD'])),
  };
  const connection = fakeConnection();
  const itinerariesService = {
    getOwnedOrThrow: jest.fn(),
    lockDayForWrite: jest.fn(),
  };
  const cascade = { removeFiles: jest.fn(() => Promise.resolve()) };
  const imageStorage = {
    save: jest.fn(() =>
      Promise.resolve('11111111-1111-4111-8111-111111111111.png'),
    ),
    remove: jest.fn(() => Promise.resolve()),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ActivitiesService,
        { provide: `${Activity.name}Model`, useValue: activityModel },
        // Real currency checks; only the database underneath is mocked.
        ReferenceDataService,
        { provide: `${ITINERARY_COUNTRY_MODEL}Model`, useValue: countryModel },
        { provide: `${ITINERARY_AIRPORT_MODEL}Model`, useValue: {} },
        { provide: `${ITINERARY_CITY_MODEL}Model`, useValue: {} },
        { provide: getConnectionToken(), useValue: connection },
        { provide: ItinerariesService, useValue: itinerariesService },
        { provide: ItineraryCascadeService, useValue: cascade },
        { provide: ImageStorageService, useValue: imageStorage },
      ],
    }).compile();
    service = moduleRef.get(ActivitiesService);

    itinerary = makeItinerary();
    itinerariesService.getOwnedOrThrow.mockResolvedValue(itinerary);
    itinerariesService.lockDayForWrite.mockResolvedValue(undefined);
    activityModel.create.mockImplementation((docs: Record<string, unknown>[]) =>
      Promise.resolve(
        docs.map((d) =>
          TestActivity.hydrate({ _id: new Types.ObjectId(), images: [], ...d }),
        ),
      ),
    );
  });

  const dayId = () => itinerary.days[0]._id.toString();

  describe('create (ITN-10)', () => {
    it('creates in a transaction that re-checks the day still exists', async () => {
      const view = await service.create(
        user,
        itinerary._id.toString(),
        dayId(),
        {
          name: 'Museum',
          time: '14:30',
          cost: { amount: 250, currency: 'EGP' },
        },
      );

      expect(view).toMatchObject({
        name: 'Museum',
        description: '',
        time: '14:30',
        cost: { amount: 250, currency: 'EGP' },
        dayId: dayId(),
        images: [],
      });
      // The day is re-checked inside the same transaction as the insert.
      expect(itinerariesService.lockDayForWrite).toHaveBeenCalledWith(
        itinerary,
        dayId(),
        FAKE_SESSION,
      );
      const [docs, options] = activityModel.create.mock.calls[0] as [
        { ownerId: Types.ObjectId }[],
        { session: unknown },
      ];
      expect(docs[0].ownerId.equals(itinerary.ownerId)).toBe(true);
      expect(options.session).toBe(FAKE_SESSION);
    });

    it('defaults: no time and no cost are stored as null', async () => {
      const view = await service.create(
        user,
        itinerary._id.toString(),
        dayId(),
        {
          name: 'Walk',
        },
      );
      expect(view).toMatchObject({ time: null, cost: null });
    });

    it('returns 404 for a day that is not in the itinerary', async () => {
      await expect(
        service.create(
          user,
          itinerary._id.toString(),
          new Types.ObjectId().toString(),
          {
            name: 'x',
          },
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(activityModel.create).not.toHaveBeenCalled();
    });

    it('returns 404 (no orphan) when the day was deleted at the same moment', async () => {
      itinerariesService.lockDayForWrite.mockRejectedValue(
        new NotFoundException('Day not found in this itinerary'),
      );

      await expect(
        service.create(user, itinerary._id.toString(), dayId(), { name: 'x' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(activityModel.create).not.toHaveBeenCalled();
    });

    it('rejects an unsupported currency with 400', async () => {
      await expect(
        service.create(user, itinerary._id.toString(), dayId(), {
          name: 'x',
          cost: { amount: 1, currency: 'XYZ' },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('update (ITN-10)', () => {
    let activity: ActivityDocument;
    let save: jest.SpyInstance;

    beforeEach(() => {
      activity = makeActivity();
      save = jest.spyOn(activity, 'save').mockResolvedValue(activity);
      activityModel.findOne.mockReturnValue(mockQuery(activity));
    });

    it('changes only the fields that were sent', async () => {
      const view = await service.update(user, activity._id.toString(), {
        name: 'Renamed',
      });
      expect(view).toMatchObject({
        name: 'Renamed',
        description: 'desc',
        time: '10:00',
        cost: { amount: 100, currency: 'EGP' },
      });
      expect(save).toHaveBeenCalled();
    });

    it('null time and null cost remove them (deliberately clearable)', async () => {
      const view = await service.update(user, activity._id.toString(), {
        time: null,
        cost: null,
      });
      expect(view).toMatchObject({ time: null, cost: null });
    });

    it('an empty description clears it', async () => {
      const view = await service.update(user, activity._id.toString(), {
        description: '',
      });
      expect(view.description).toBe('');
    });

    it('rejects an empty body with 400 before loading anything', async () => {
      await expect(
        service.update(user, activity._id.toString(), {}),
      ).rejects.toThrow(new BadRequestException('Nothing to update'));
      expect(activityModel.findOne).not.toHaveBeenCalled();
    });

    it('validates the currency of a new cost', async () => {
      await expect(
        service.update(user, activity._id.toString(), {
          cost: { amount: 5, currency: 'XYZ' },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(save).not.toHaveBeenCalled();
    });

    it('returns 404 for a missing or not-owned activity', async () => {
      activityModel.findOne.mockReturnValue(mockQuery(null));
      await expect(
        service.update(user, new Types.ObjectId().toString(), { name: 'x' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('turns a concurrent-edit VersionError into 409', async () => {
      save.mockRejectedValue(
        new MongooseError.VersionError(activity, 0, ['name']),
      );
      await expect(
        service.update(user, activity._id.toString(), { name: 'x' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('remove (ITN-10)', () => {
    it('deletes within the owner scope, then deletes its image files', async () => {
      const activity = makeActivity(2);
      activityModel.findOneAndDelete.mockReturnValue(
        mockQuery(activity.toObject()),
      );

      await service.remove(user, activity._id.toString());

      const [filter] = activityModel.findOneAndDelete.mock.calls[0] as [
        { ownerId: Types.ObjectId },
      ];
      expect(filter.ownerId.toString()).toBe(user.userId);
      expect(cascade.removeFiles).toHaveBeenCalledWith(
        activity.images.map((i) => i.fileName),
      );
    });

    it('returns 404 when nothing was deleted', async () => {
      activityModel.findOneAndDelete.mockReturnValue(mockQuery(null));
      await expect(
        service.remove(user, new Types.ObjectId().toString()),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(cascade.removeFiles).not.toHaveBeenCalled();
    });
  });

  describe('addImage (ITN-12, GEN-08)', () => {
    const png = Buffer.concat([PNG_HEADER, Buffer.alloc(32)]);

    it.each([
      ['no file', undefined, 'An image file is required'],
      ['an empty file', file(Buffer.alloc(0)), 'The image file is empty'],
      [
        'a GIF named photo.png',
        file(Buffer.concat([GIF_HEADER, Buffer.alloc(32)])),
        'Only JPG and PNG images are allowed',
      ],
    ])('rejects %s with 400 without touching storage', async (_l, f, msg) => {
      await expect(
        service.addImage(user, new Types.ObjectId().toString(), f),
      ).rejects.toThrow(msg);
      expect(imageStorage.save).not.toHaveBeenCalled();
    });

    it('rejects a 6th image with 409 before writing to disk', async () => {
      activityModel.findOne.mockReturnValue(mockQuery(makeActivity(5)));

      await expect(
        service.addImage(user, new Types.ObjectId().toString(), file(png)),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(imageStorage.save).not.toHaveBeenCalled();
    });

    it('pushes with an atomic "no 5th image yet" condition', async () => {
      const activity = makeActivity(4);
      activityModel.findOne.mockReturnValue(mockQuery(activity));
      activityModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 1 }));

      await service.addImage(user, activity._id.toString(), file(png));

      const [filter, update] = activityModel.updateOne.mock.calls[0] as [
        Record<string, unknown>,
        { $push: { images: { mimeType: string; size: number } } },
      ];
      expect(filter['images.4']).toEqual({ $exists: false });
      expect(update.$push.images).toMatchObject({
        mimeType: 'image/png',
        size: png.length,
      });
      expect(imageStorage.save).toHaveBeenCalledWith(png, 'image/png');
    });

    it('lost the race (another upload took the 5th slot): 409 and the file is deleted', async () => {
      activityModel.findOne.mockReturnValue(mockQuery(makeActivity(4)));
      activityModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 0 }));
      activityModel.exists.mockReturnValue(mockQuery({ _id: 'x' }));

      await expect(
        service.addImage(user, new Types.ObjectId().toString(), file(png)),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(imageStorage.remove).toHaveBeenCalledWith([
        '11111111-1111-4111-8111-111111111111.png',
      ]);
    });

    it('activity deleted during the upload: 404 and the file is deleted', async () => {
      activityModel.findOne.mockReturnValue(mockQuery(makeActivity(0)));
      activityModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 0 }));
      activityModel.exists.mockReturnValue(mockQuery(null));

      await expect(
        service.addImage(user, new Types.ObjectId().toString(), file(png)),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(imageStorage.remove).toHaveBeenCalled();
    });

    describe('the database write THROWS after the file was saved', () => {
      const SAVED = '11111111-1111-4111-8111-111111111111.png';
      const dbDown = new Error('connection reset');

      beforeEach(() => {
        activityModel.findOne.mockReturnValue(mockQuery(makeActivity(0)));
        activityModel.updateOne.mockReturnValue({
          exec: () => Promise.reject(dbDown),
        });
      });

      it('image not attached: deletes the new file and reports the error', async () => {
        activityModel.exists.mockReturnValue(mockQuery(null));

        await expect(
          service.addImage(user, new Types.ObjectId().toString(), file(png)),
        ).rejects.toBe(dbDown);

        // The check asks for THIS file on THIS user's activity.
        const [filter] = activityModel.exists.mock.calls[0] as [
          Record<string, unknown>,
        ];
        expect(filter['images.fileName']).toBe(SAVED);
        expect(imageStorage.remove).toHaveBeenCalledWith([SAVED]);
      });

      it('image actually attached (reply lost): keeps the file and succeeds', async () => {
        const activity = makeActivity(1);
        activityModel.exists.mockReturnValue(mockQuery({ _id: activity._id }));
        activityModel.findOne.mockReturnValue(mockQuery(activity));

        await expect(
          service.addImage(user, activity._id.toString(), file(png)),
        ).resolves.toMatchObject({ id: activity._id.toString() });
        expect(imageStorage.remove).not.toHaveBeenCalled();
      });

      it('cannot even check: keeps the file (never break an image) and reports the error', async () => {
        activityModel.exists.mockReturnValue({
          exec: () => Promise.reject(new Error('still down')),
        });

        await expect(
          service.addImage(user, new Types.ObjectId().toString(), file(png)),
        ).rejects.toBe(dbDown);
        expect(imageStorage.remove).not.toHaveBeenCalled();
      });
    });
  });

  describe('removeImage (ITN-12)', () => {
    it('pulls the image, then deletes its file', async () => {
      const activity = makeActivity(2);
      const image = activity.images[1];
      activityModel.findOne.mockReturnValue(mockQuery(activity));
      activityModel.updateOne.mockReturnValue(mockQuery({ matchedCount: 1 }));

      await service.removeImage(
        user,
        activity._id.toString(),
        image._id.toString(),
      );

      const [, update] = activityModel.updateOne.mock.calls[0] as [
        unknown,
        { $pull: { images: { _id: Types.ObjectId } } },
      ];
      expect(update.$pull.images._id.equals(image._id)).toBe(true);
      expect(cascade.removeFiles).toHaveBeenCalledWith([image.fileName]);
    });

    it('returns 404 for an image that is not on the activity', async () => {
      activityModel.findOne.mockReturnValue(mockQuery(makeActivity(1)));
      await expect(
        service.removeImage(
          user,
          new Types.ObjectId().toString(),
          new Types.ObjectId().toString(),
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(cascade.removeFiles).not.toHaveBeenCalled();
    });
  });
});
