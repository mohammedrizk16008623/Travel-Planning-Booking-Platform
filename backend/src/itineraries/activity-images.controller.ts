import {
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Req,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';

import { ActivityImageAccessService } from './activity-image-access.service';
import { ACTIVITY_IMAGE_ROUTE } from './activity-view';
import { ItineraryJwtAuthGuard } from './auth/jwt-auth.guard';
import { ImageStorageService } from './storage/image-storage.service';

/**
 * GEN-08: "stored on the server and served by URL".
 *
 * Login is OPTIONAL here: images of public itineraries are served to anyone
 * (ITN-21); images of private or hidden itineraries only to the owner or an
 * admin (ITN-20, GEN-10). Not allowed and not found both give 404, so the
 * response never reveals that a private image exists.
 *
 * `no-store`: browsers and proxies must not keep a copy, so making an
 * itinerary private takes effect immediately for everyone, including people
 * who loaded the image while it was public.
 */
@ApiTags('Itinerary activities')
@Controller(ACTIVITY_IMAGE_ROUTE)
export class ActivityImagesController {
  constructor(
    private readonly imageStorage: ImageStorageService,
    private readonly imageAccess: ActivityImageAccessService,
    private readonly auth: ItineraryJwtAuthGuard,
  ) {}

  @Get(':fileName')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Get an activity image by its URL (GEN-08)',
    description:
      'Public itineraries: anyone. Private or hidden: only the owner (or an admin), sent with the login cookie.',
  })
  @ApiProduces('image/jpeg', 'image/png')
  @ApiOkResponse({ description: 'The image file' })
  @ApiNotFoundResponse({ description: 'No such image, or not allowed' })
  async getImage(
    @Param('fileName') fileName: string,
    @Req() request: Request,
  ): Promise<StreamableFile> {
    const allowed = await this.imageAccess.canView(fileName, () =>
      this.auth.identify(request),
    );
    const image = allowed ? await this.imageStorage.open(fileName) : null;
    if (!image) {
      throw new NotFoundException('Image not found');
    }
    return new StreamableFile(image.stream, {
      type: image.mimeType,
      disposition: 'inline',
    });
  }
}
