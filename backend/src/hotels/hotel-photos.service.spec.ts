// Mock @nestjs/mongoose before importing anything that uses it to avoid Jest ESM errors
jest.mock('@nestjs/mongoose', () => ({
  Prop: () => () => {},
  Schema: () => () => {},
  SchemaFactory: {
    createForClass: () => ({
      index: jest.fn(),
    }),
  },
  InjectModel: () => () => {},
  InjectConnection: () => () => {},
  getModelToken: (name: string) => `${name}Model`,
}));

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Model, Types } from 'mongoose';

import { UserRole } from '../users/schemas/user.schema';
import type { AuthService } from '../auth/auth.service';
import { HotelPhotosService, hotelPhotoUrl } from './hotel-photos.service';
import { HotelDocument } from './schemas/hotel.schema';
import { HotelPhotoStorageService } from './storage/hotel-photo-storage.service';

const PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const GIF_HEADER = Buffer.from('GIF89a');
const STORED_NAME = '0f8fad5b-d9cb-469f-a165-70867728950e.png';

describe('HotelPhotosService (HTL-01, GEN-08)', () => {
  const hotelId = new Types.ObjectId().toHexString();
  const moderatorId = new Types.ObjectId().toHexString();

  // The shared JwtAuthGuard only gives the service a user id; the role is
  // looked up through AuthService, mocked here.
  const moderator = moderatorId;
  const otherModerator = new Types.ObjectId().toHexString();
  const admin = new Types.ObjectId().toHexString();
  const roles: Record<string, UserRole> = {
    [moderator]: UserRole.HOTEL_MODERATOR,
    [otherModerator]: UserRole.HOTEL_MODERATOR,
    [admin]: UserRole.ADMIN,
  };
  const authService = {
    getAuthenticatedUser: jest.fn((userId: string) =>
      Promise.resolve({ id: userId, role: roles[userId] }),
    ),
  };

  const findById = jest.fn();
  const findOneAndUpdate = jest.fn();
  const findByIdAndUpdate = jest.fn();
  const storage = {
    save: jest.fn(),
    remove: jest.fn(),
  };

  let service: HotelPhotosService;

  const png = () => {
    const buffer = Buffer.concat([PNG_HEADER, Buffer.from('pixels')]);
    return {
      buffer,
      size: buffer.length,
      mimetype: 'image/png',
      originalname: 'a.png',
    };
  };

  const hotelWith = (photos: string[], assignedModerator = moderatorId) => ({
    _id: new Types.ObjectId(hotelId),
    moderatorId: new Types.ObjectId(assignedModerator),
    photos,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    storage.save.mockResolvedValue(STORED_NAME);
    storage.remove.mockResolvedValue(undefined);
    service = new HotelPhotosService(
      {
        findById,
        findOneAndUpdate,
        findByIdAndUpdate,
      } as unknown as Model<HotelDocument>,
      storage as unknown as HotelPhotoStorageService,
      authService as unknown as AuthService,
    );
  });

  describe('addPhoto', () => {
    it('stores the file and pushes its URL for the assigned moderator', async () => {
      findById.mockResolvedValue(hotelWith([]));
      const updated = { photos: [hotelPhotoUrl(STORED_NAME)] };
      findOneAndUpdate.mockResolvedValue(updated);

      await expect(service.addPhoto(hotelId, moderator, png())).resolves.toBe(
        updated,
      );
      expect(storage.save).toHaveBeenCalledWith(
        expect.any(Buffer),
        'image/png',
      );
      const [filter, update] = findOneAndUpdate.mock.calls[0] as [
        Record<string, unknown>,
        Record<string, unknown>,
      ];
      expect(filter['photos.4']).toEqual({ $exists: false });
      expect(update).toEqual({
        $push: { photos: `/api/hotels/photos/${STORED_NAME}` },
      });
    });

    it('lets an admin upload to any hotel', async () => {
      findById.mockResolvedValue(hotelWith([], otherModerator));
      findOneAndUpdate.mockResolvedValue({ photos: [] });
      await expect(
        service.addPhoto(hotelId, admin, png()),
      ).resolves.toBeDefined();
    });

    it('rejects a moderator of a different hotel with 403', async () => {
      findById.mockResolvedValue(hotelWith([]));
      await expect(
        service.addPhoto(hotelId, otherModerator, png()),
      ).rejects.toThrow(ForbiddenException);
      expect(storage.save).not.toHaveBeenCalled();
    });

    it.each([
      ['no file', undefined],
      [
        'an empty file',
        {
          buffer: Buffer.alloc(0),
          size: 0,
          mimetype: 'image/png',
          originalname: 'a.png',
        },
      ],
      [
        'a GIF renamed to .png',
        {
          buffer: GIF_HEADER,
          size: GIF_HEADER.length,
          mimetype: 'image/png',
          originalname: 'a.png',
        },
      ],
    ])('rejects %s with 400', async (_label, file) => {
      await expect(service.addPhoto(hotelId, moderator, file)).rejects.toThrow(
        BadRequestException,
      );
      expect(storage.save).not.toHaveBeenCalled();
    });

    it('rejects a 6th photo before writing to disk', async () => {
      findById.mockResolvedValue(hotelWith(['1', '2', '3', '4', '5']));
      await expect(service.addPhoto(hotelId, moderator, png())).rejects.toThrow(
        ConflictException,
      );
      expect(storage.save).not.toHaveBeenCalled();
    });

    it('deletes the saved file if a concurrent upload filled the last slot', async () => {
      findById.mockResolvedValue(hotelWith(['1', '2', '3', '4']));
      findOneAndUpdate.mockResolvedValue(null);
      await expect(service.addPhoto(hotelId, moderator, png())).rejects.toThrow(
        ConflictException,
      );
      expect(storage.remove).toHaveBeenCalledWith([STORED_NAME]);
    });

    it('returns 404 for a missing hotel and 400 for a bad id', async () => {
      findById.mockResolvedValue(null);
      await expect(service.addPhoto(hotelId, moderator, png())).rejects.toThrow(
        NotFoundException,
      );
      await expect(
        service.addPhoto('not-an-id', moderator, png()),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('removePhoto', () => {
    it('pulls the URL, then deletes the file', async () => {
      findById.mockResolvedValue(hotelWith([hotelPhotoUrl(STORED_NAME)]));
      findByIdAndUpdate.mockResolvedValue({ photos: [] });

      await service.removePhoto(hotelId, moderator, STORED_NAME);
      expect(findByIdAndUpdate).toHaveBeenCalledWith(
        expect.anything(),
        { $pull: { photos: hotelPhotoUrl(STORED_NAME) } },
        { new: true },
      );
      expect(storage.remove).toHaveBeenCalledWith([STORED_NAME]);
    });

    it('returns 404 for a photo that is not on this hotel', async () => {
      findById.mockResolvedValue(hotelWith([]));
      await expect(
        service.removePhoto(hotelId, moderator, STORED_NAME),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.removePhoto(hotelId, moderator, '../../main.ts'),
      ).rejects.toThrow(NotFoundException);
      expect(storage.remove).not.toHaveBeenCalled();
    });
  });
});
