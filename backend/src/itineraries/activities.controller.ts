import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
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
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { ActivitiesService } from './activities.service';
import type { AuthenticatedUser } from './auth/authenticated-user';
import { CurrentUser } from './auth/current-user.decorator';
import {
  ACCESS_TOKEN_COOKIE,
  ItineraryJwtAuthGuard,
} from './auth/jwt-auth.guard';
import { TravelerOnlyGuard } from './auth/traveler-only.guard';
import { ParseObjectIdPipe } from './common/parse-object-id.pipe';
import { CreateActivityDto, UpdateActivityDto } from './dto/activity.dto';
import type { UploadedImageFile } from './storage/uploaded-image-file';

/** GEN-08: 5 MB per image. Larger uploads are cut off with 413. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * ITN-10 / ITN-12. The create route is nested under the day it belongs to;
 * the other routes address an activity directly by its own id, as in the
 * official route list. Both kinds act on the same `activities` collection.
 */
@ApiTags('Itinerary activities')
@ApiCookieAuth(ACCESS_TOKEN_COOKIE)
@ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
@ApiForbiddenResponse({ description: 'Account suspended or not a traveller' })
@UseGuards(ItineraryJwtAuthGuard, TravelerOnlyGuard)
@Controller('api')
export class ActivitiesController {
  constructor(private readonly activitiesService: ActivitiesService) {}

  @Post('itineraries/:id/days/:dayId/activities')
  @ApiOperation({
    summary: 'Add an activity to a day (ITN-10)',
    description:
      'name is required; description, time (HH:mm) and cost are optional.',
  })
  @ApiCreatedResponse({ description: 'The created activity' })
  @ApiBadRequestResponse({ description: 'Invalid input or currency' })
  @ApiNotFoundResponse({
    description: 'Itinerary or day not found / not yours',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('dayId', ParseObjectIdPipe) dayId: string,
    @Body() dto: CreateActivityDto,
  ) {
    return this.activitiesService.create(user, id, dayId, dto);
  }

  @Patch('activities/:id')
  @ApiOperation({
    summary: 'Edit an activity (ITN-10)',
    description:
      'Omitted fields are unchanged. time: null / cost: null remove them; description: "" clears it.',
  })
  @ApiOkResponse({ description: 'The updated activity' })
  @ApiBadRequestResponse({ description: 'Invalid input or empty body' })
  @ApiNotFoundResponse({ description: 'Activity not found / not yours' })
  @ApiConflictResponse({ description: 'Concurrent edit' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateActivityDto,
  ) {
    return this.activitiesService.update(user, id, dto);
  }

  @Delete('activities/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete an activity and its images (ITN-10)' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'Activity not found / not yours' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.activitiesService.remove(user, id);
  }

  @Post('activities/:id/images')
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
    }),
  )
  @ApiOperation({
    summary: 'Attach an image to an activity (ITN-12, GEN-08)',
    description:
      'multipart/form-data with one file in the field "image". JPG or PNG (checked from the file content), max 5 MB, max 5 images per activity.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['image'],
      properties: { image: { type: 'string', format: 'binary' } },
    },
  })
  @ApiCreatedResponse({ description: 'The activity with its images' })
  @ApiBadRequestResponse({
    description: 'No file, empty file, wrong field, or not a JPG/PNG',
  })
  @ApiPayloadTooLargeResponse({ description: 'File larger than 5 MB' })
  @ApiNotFoundResponse({ description: 'Activity not found / not yours' })
  @ApiConflictResponse({ description: 'Already 5 images' })
  addImage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @UploadedFile() file: UploadedImageFile | undefined,
  ) {
    return this.activitiesService.addImage(user, id, file);
  }

  @Delete('activities/:id/images/:imageId')
  @ApiOperation({ summary: 'Remove an image from an activity (ITN-12)' })
  @ApiOkResponse({ description: 'The activity with its remaining images' })
  @ApiNotFoundResponse({ description: 'Activity or image not found' })
  removeImage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('imageId', ParseObjectIdPipe) imageId: string,
  ) {
    return this.activitiesService.removeImage(user, id, imageId);
  }
}
