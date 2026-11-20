import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { UserRole } from '../users/schemas/user.schema';
import { detectImageType } from '../itineraries/storage/image-signature';
import type { UploadedImageFile } from '../itineraries/storage/uploaded-image-file';
import { AuthService } from '../auth/auth.service';
import { Hotel, HotelDocument } from './schemas/hotel.schema';
import {
  HotelPhotoStorageService,
  isStoredHotelPhotoName,
} from './storage/hotel-photo-storage.service';

/** GEN-08: at most 5 images per hotel. */
export const MAX_HOTEL_PHOTOS = 5;

/** Public URL prefix the stored photos are served from. */
export const HOTEL_PHOTO_ROUTE = 'api/hotels/photos';

export function hotelPhotoUrl(fileName: string): string {
  return `/${HOTEL_PHOTO_ROUTE}/${fileName}`;
}

/**
 * HTL-01 + GEN-08: upload and remove hotel photos.
 *
 * Allowed for an admin (who creates hotels) and for the hotel moderator
 * assigned to that hotel (who edits its profile).
 */
@Injectable()
export class HotelPhotosService {
  constructor(
    @InjectModel(Hotel.name) private readonly hotelModel: Model<HotelDocument>,
    private readonly storage: HotelPhotoStorageService,
    private readonly authService: AuthService,
  ) {}

  private async getManageableHotel(
    hotelId: string,
    userId: string,
  ): Promise<HotelDocument> {
    if (!Types.ObjectId.isValid(hotelId)) {
      throw new BadRequestException('Invalid hotel ID format.');
    }
    const hotel = await this.hotelModel.findById(hotelId);
    if (!hotel) {
      throw new NotFoundException('Hotel not found.');
    }
    // The shared JwtAuthGuard only attaches the user id, so the role is read
    // the same way the shared RolesGuard reads it.
    const { role } = await this.authService.getAuthenticatedUser(userId);
    if (role === UserRole.ADMIN) {
      return hotel;
    }
    if (!hotel.moderatorId || hotel.moderatorId.toString() !== userId) {
      throw new ForbiddenException(
        'You are only allowed to manage your assigned hotel.',
      );
    }
    return hotel;
  }

  private tooManyPhotos(): ConflictException {
    return new ConflictException(
      `A hotel can have at most ${MAX_HOTEL_PHOTOS} photos (GEN-08)`,
    );
  }

  async addPhoto(
    hotelId: string,
    userId: string,
    file: UploadedImageFile | undefined,
  ) {
    if (!file) {
      throw new BadRequestException(
        "An image file is required in the form field 'image'",
      );
    }
    if (file.size === 0) {
      throw new BadRequestException('The image file is empty');
    }
    // Decide the type from the file's bytes, not its name or Content-Type.
    const mimeType = detectImageType(file.buffer);
    if (!mimeType) {
      throw new BadRequestException('Only JPG and PNG images are allowed');
    }

    // Cheap early check so a full hotel does not cost a disk write.
    const hotel = await this.getManageableHotel(hotelId, userId);
    if (hotel.photos.length >= MAX_HOTEL_PHOTOS) {
      throw this.tooManyPhotos();
    }

    const fileName = await this.storage.save(file.buffer, mimeType);
    const url = hotelPhotoUrl(fileName);

    // The real limit check is done by the database in one step ("push only if
    // there is no 5th photo yet"), so two simultaneous uploads at 4 photos
    // cannot both succeed.
    const updated = await this.hotelModel.findOneAndUpdate(
      {
        _id: hotel._id,
        [`photos.${MAX_HOTEL_PHOTOS - 1}`]: { $exists: false },
      },
      { $push: { photos: url } },
      { new: true },
    );
    if (!updated) {
      await this.storage.remove([fileName]);
      throw this.tooManyPhotos();
    }
    return updated;
  }

  async removePhoto(hotelId: string, userId: string, fileName: string) {
    const hotel = await this.getManageableHotel(hotelId, userId);
    const url = hotelPhotoUrl(fileName);
    if (!isStoredHotelPhotoName(fileName) || !hotel.photos.includes(url)) {
      throw new NotFoundException('Photo not found on this hotel.');
    }
    const updated = await this.hotelModel.findByIdAndUpdate(
      hotel._id,
      { $pull: { photos: url } },
      { new: true },
    );
    // Delete the file only after the database no longer points to it.
    await this.storage.remove([fileName]);
    return updated;
  }
}
