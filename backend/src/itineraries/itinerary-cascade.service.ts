import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';

import { Activity } from './schemas/activity.schema';
import { ImageStorageService } from './storage/image-storage.service';

/**
 * Deletes the records that belong to a day or an itinerary.
 *
 * Callers run these methods INSIDE a MongoDB transaction together with the
 * day/itinerary change, so either everything is deleted or nothing is.
 *
 * Image files cannot be part of a database transaction. These methods
 * therefore only return the file names; the caller deletes the files with
 * `removeFiles` AFTER the transaction has committed. If a file delete fails,
 * it leaves an unreachable file, never an activity pointing at a missing
 * image.
 *
 * (Budget entries and transport costs are added here in the budgets branch.)
 */
@Injectable()
export class ItineraryCascadeService {
  constructor(
    @InjectModel(Activity.name)
    private readonly activityModel: Model<Activity>,
    private readonly imageStorage: ImageStorageService,
  ) {}

  /** ITN-07: delete everything attached to one day. */
  async deleteForDay(
    itineraryId: Types.ObjectId,
    dayId: Types.ObjectId,
    session: ClientSession,
  ): Promise<string[]> {
    return this.deleteActivities({ itineraryId, dayId }, session);
  }

  /** ITN-01: delete everything attached to an itinerary. */
  async deleteForItinerary(
    itineraryId: Types.ObjectId,
    session: ClientSession,
  ): Promise<string[]> {
    return this.deleteActivities({ itineraryId }, session);
  }

  /** Deletes image files; call only after the transaction committed. */
  async removeFiles(fileNames: string[]): Promise<void> {
    await this.imageStorage.remove(fileNames);
  }

  private async deleteActivities(
    filter: { itineraryId: Types.ObjectId; dayId?: Types.ObjectId },
    session: ClientSession,
  ): Promise<string[]> {
    const activities = await this.activityModel
      .find(filter)
      .select('images.fileName')
      .session(session)
      .lean()
      .exec();

    await this.activityModel.deleteMany(filter).session(session).exec();

    return activities.flatMap((activity) =>
      activity.images.map((image) => image.fileName),
    );
  }
}
