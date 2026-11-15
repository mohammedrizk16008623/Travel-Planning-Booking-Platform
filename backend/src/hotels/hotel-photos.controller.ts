import {
  Controller,
  Delete,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';

import { UserRole } from '../users/schemas/user.schema';
import type { UploadedImageFile } from '../itineraries/storage/uploaded-image-file';
import {
  ACCESS_TOKEN_COOKIE,
  CurrentHotelUser,
  HotelRoles,
  HotelRolesGuard,
  HotelsAuthGuard,
} from './auth/hotels-auth.guard';
import type { HotelUser } from './auth/hotels-auth.guard';
import { HotelPhotosService } from './hotel-photos.service';
import { HotelPhotoStorageService } from './storage/hotel-photo-storage.service';

/** GEN-08: max 5 MB per image. */
export const MAX_HOTEL_PHOTO_BYTES = 5 * 1024 * 1024;

/** Upload and remove photos of a hotel (HTL-01, GEN-08). */
@ApiTags('Hotels & Rooms')
@Controller('api/hotels/:id/photos')
export class HotelPhotosController {
  constructor(private readonly photosService: HotelPhotosService) {}

  @Post()
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.ADMIN, UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: MAX_HOTEL_PHOTO_BYTES, files: 1 },
    }),
  )
  @ApiOperation({
    summary:
      'Upload a hotel photo (Admin or assigned moderator - HTL-01, GEN-08)',
    description:
      'multipart/form-data with one file in the field "image". JPG or PNG (checked from the file content), max 5 MB, max 5 photos per hotel. The photo URL is added to the hotel\'s photos.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['image'],
      properties: { image: { type: 'string', format: 'binary' } },
    },
  })
  @ApiCreatedResponse({ description: 'The hotel with its photos' })
  @ApiBadRequestResponse({
    description: 'No file, empty file, wrong field, or not a JPG/PNG',
  })
  @ApiPayloadTooLargeResponse({ description: 'File larger than 5 MB' })
  @ApiNotFoundResponse({ description: 'Hotel not found' })
  @ApiConflictResponse({ description: 'Hotel already has 5 photos' })
  addPhoto(
    @Param('id') id: string,
    @CurrentHotelUser() user: HotelUser,
    @UploadedFile() file: UploadedImageFile | undefined,
  ) {
    return this.photosService.addPhoto(id, user, file);
  }

  @Delete(':fileName')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.ADMIN, UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'Remove an uploaded hotel photo (HTL-01, GEN-08)',
  })
  @ApiOkResponse({ description: 'The hotel with its remaining photos' })
  @ApiNotFoundResponse({ description: 'Hotel or photo not found' })
  removePhoto(
    @Param('id') id: string,
    @Param('fileName') fileName: string,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.photosService.removePhoto(id, user, fileName);
  }
}

/** Serves stored hotel photos by URL (GEN-08). Hotels are public, so no login. */
@ApiTags('Hotels & Rooms')
// Literal path (not HOTEL_PHOTO_ROUTE) so the Postman route scanner can read it.
@Controller('api/hotels/photos')
export class HotelPhotoFilesController {
  constructor(private readonly storage: HotelPhotoStorageService) {}

  @Get(':fileName')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ summary: 'Get a hotel photo by its URL (GEN-08)' })
  @ApiProduces('image/jpeg', 'image/png')
  @ApiOkResponse({ description: 'The image file' })
  @ApiNotFoundResponse({ description: 'No such photo' })
  async getPhoto(@Param('fileName') fileName: string): Promise<StreamableFile> {
    const photo = await this.storage.open(fileName);
    if (!photo) {
      throw new NotFoundException('Photo not found');
    }
    return new StreamableFile(photo.stream, {
      type: photo.mimeType,
      disposition: 'inline',
    });
  }
}
