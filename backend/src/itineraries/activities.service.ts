import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Error as MongooseError, Model, Types } from 'mongoose';

import { ActivityView, toActivityView } from './activity-view';
import { AuthenticatedUser } from './auth/authenticated-user';
import { CreateActivityDto, UpdateActivityDto } from './dto/activity.dto';
import { ItinerariesService } from './itineraries.service';
import { ItineraryCascadeService } from './itinerary-cascade.service';
import { ReferenceDataService } from './reference-data.service';
import {
  Activity,
  ActivityDocument,
  MAX_ACTIVITY_IMAGES,
} from './schemas/activity.schema';
import { detectImageType } from './storage/image-signature';
import { ImageStorageService } from './storage/image-storage.service';
import { UploadedImageFile } from './storage/uploaded-image-file';

/**
 * ITN-10 (activities) and ITN-12 / GEN-08 (activity images).
 *
 * Ownership: every query on /api/activities/:id filters by the current
 * user's id, so another user's activity is simply "not found" (404).
 */
@Injectable()
export class ActivitiesService {
  private readonly logger = new Logger(ActivitiesService.name);

  constructor(
    @InjectModel(Activity.name)
    private readonly activityModel: Model<Activity>,
    @InjectConnection()
    private readonly connection: Connection,
    private readonly itinerariesService: ItinerariesService,
    private readonly referenceData: ReferenceDataService,
    private readonly cascade: ItineraryCascadeService,
    private readonly imageStorage: ImageStorageService,
  ) {}

  /** ITN-10: add an activity to a day of one of my itineraries. */
  async create(
    user: AuthenticatedUser,
    itineraryId: string,
    dayId: string,
    dto: CreateActivityDto,
  ): Promise<ActivityView> {
    const itinerary = await this.itinerariesService.getOwnedOrThrow(
      user,
      itineraryId,
    );
    if (!itinerary.days.id(dayId)) {
      throw new NotFoundException('Day not found in this itinerary');
    }
    if (dto.cost) {
      await this.referenceData.assertSupportedCurrency(dto.cost.currency);
    }

    let created: ActivityDocument | undefined;
    await this.connection.transaction(async (session) => {
      // Guards against the day being deleted at the same moment.
      await this.itinerariesService.lockDayForWrite(itinerary, dayId, session);
      [created] = await this.activityModel.create(
        [
          {
            ownerId: itinerary.ownerId,
            itineraryId: itinerary._id,
            dayId: new Types.ObjectId(dayId),
            name: dto.name,
            description: dto.description ?? '',
            time: dto.time ?? null,
            cost: dto.cost ?? null,
          },
        ],
        { session },
      );
    });

    return toActivityView(created!);
  }

  /** ITN-10: edit an activity. `null` time/cost removes them. */
  async update(
    user: AuthenticatedUser,
    activityId: string,
    dto: UpdateActivityDto,
  ): Promise<ActivityView> {
    if (Object.values(dto).every((value) => value === undefined)) {
      throw new BadRequestException('Nothing to update');
    }

    const activity = await this.getOwnedOrThrow(user, activityId);

    if (dto.name !== undefined) activity.name = dto.name;
    if (dto.description !== undefined) activity.description = dto.description;
    if (dto.time !== undefined) activity.time = dto.time; // null clears
    if (dto.cost !== undefined) {
      if (dto.cost !== null) {
        await this.referenceData.assertSupportedCurrency(dto.cost.currency);
      }
      activity.cost = dto.cost; // null clears
    }

    try {
      await activity.save();
    } catch (error) {
      if (error instanceof MongooseError.VersionError) {
        throw new ConflictException(
          'This activity was changed by another request. Reload and try again.',
        );
      }
      throw error;
    }
    return toActivityView(activity);
  }

  /** ITN-10: delete an activity and (after that) its image files. */
  async remove(user: AuthenticatedUser, activityId: string): Promise<void> {
    const deleted = await this.activityModel
      .findOneAndDelete(this.ownedFilter(user, activityId))
      .lean()
      .exec();
    if (!deleted) {
      throw new NotFoundException('Activity not found');
    }
    await this.cascade.removeFiles(deleted.images.map((i) => i.fileName));
  }

  /**
   * ITN-12 / GEN-08: attach one JPG/PNG image (max 5 MB; max 5 per activity).
   * The 5 MB limit is enforced earlier by the upload interceptor (413).
   */
  async addImage(
    user: AuthenticatedUser,
    activityId: string,
    file: UploadedImageFile | undefined,
  ): Promise<ActivityView> {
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

    // Cheap early check so a full activity does not cost a disk write.
    const current = await this.getOwnedOrThrow(user, activityId);
    if (current.images.length >= MAX_ACTIVITY_IMAGES) {
      throw this.tooManyImages();
    }

    const fileName = await this.imageStorage.save(file.buffer, mimeType);

    // The real limit check: "push only if there is no 5th image yet", done
    // by the database in ONE step, so two simultaneous uploads at 4 images
    // cannot both succeed (the second one matches nothing).
    let pushed: { matchedCount: number };
    try {
      pushed = await this.activityModel
        .updateOne(
          {
            ...this.ownedFilter(user, activityId),
            [`images.${MAX_ACTIVITY_IMAGES - 1}`]: { $exists: false },
          },
          {
            $push: { images: { fileName, mimeType, size: file.size } },
          },
        )
        .exec();
    } catch (error) {
      // The write failed, or MAY have succeeded with the reply lost.
      if (await this.isImageAttached(user, activityId, fileName)) {
        return this.getViewOrThrow(user, activityId); // it did succeed
      }
      throw error;
    }

    if (pushed.matchedCount === 0) {
      await this.imageStorage.remove([fileName]);
      const stillExists = await this.activityModel
        .exists(this.ownedFilter(user, activityId))
        .exec();
      throw stillExists
        ? this.tooManyImages()
        : new NotFoundException('Activity not found');
    }

    return this.getViewOrThrow(user, activityId);
  }

  /** ITN-12: remove one image from an activity, then delete its file. */
  async removeImage(
    user: AuthenticatedUser,
    activityId: string,
    imageId: string,
  ): Promise<ActivityView> {
    const activity = await this.getOwnedOrThrow(user, activityId);
    const image = activity.images.id(imageId);
    if (!image) {
      throw new NotFoundException('Image not found on this activity');
    }

    await this.activityModel
      .updateOne(this.ownedFilter(user, activityId), {
        $pull: { images: { _id: image._id } },
      })
      .exec();
    await this.cascade.removeFiles([image.fileName]);

    return this.getViewOrThrow(user, activityId);
  }

  /**
   * After a failed image write: was the file attached anyway?
   *
   * - not attached -> delete the new file (otherwise it would be an orphan
   *   that no later delete could ever find) and return false
   * - attached     -> keep the file (deleting it would break a real image)
   * - can't check  -> keep the file: a leftover file costs only disk space,
   *   a deleted attached file breaks what the user sees. The name is logged
   *   so it can be found and removed by hand.
   */
  private async isImageAttached(
    user: AuthenticatedUser,
    activityId: string,
    fileName: string,
  ): Promise<boolean> {
    let attached: unknown;
    try {
      attached = await this.activityModel
        .exists({
          ...this.ownedFilter(user, activityId),
          'images.fileName': fileName,
        })
        .exec();
    } catch {
      this.logger.warn(
        `Image upload failed and could not be verified; kept file ${fileName} for manual cleanup`,
      );
      return false;
    }
    if (!attached) {
      await this.imageStorage.remove([fileName]);
      return false;
    }
    return true;
  }

  private ownedFilter(user: AuthenticatedUser, activityId: string) {
    return {
      _id: new Types.ObjectId(activityId),
      ownerId: new Types.ObjectId(user.userId),
    };
  }

  private async getOwnedOrThrow(
    user: AuthenticatedUser,
    activityId: string,
  ): Promise<ActivityDocument> {
    const activity = await this.activityModel
      .findOne(this.ownedFilter(user, activityId))
      .exec();
    if (!activity) {
      throw new NotFoundException('Activity not found');
    }
    return activity;
  }

  private async getViewOrThrow(
    user: AuthenticatedUser,
    activityId: string,
  ): Promise<ActivityView> {
    const activity = await this.activityModel
      .findOne(this.ownedFilter(user, activityId))
      .lean()
      .exec();
    if (!activity) {
      throw new NotFoundException('Activity not found');
    }
    return toActivityView(activity);
  }

  private tooManyImages() {
    return new ConflictException(
      `An activity can have at most ${MAX_ACTIVITY_IMAGES} images`,
    );
  }
}
