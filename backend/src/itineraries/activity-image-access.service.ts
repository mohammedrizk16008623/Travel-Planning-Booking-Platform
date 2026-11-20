import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { AuthenticatedUser } from './auth/authenticated-user';
import { Activity } from './schemas/activity.schema';
import { Itinerary, ItineraryVisibility } from './schemas/itinerary.schema';

/**
 * Who may download an activity image (GEN-08 "served by URL").
 *
 * An image follows its itinerary's CURRENT visibility, checked on every
 * request, so making an itinerary Private (ITN-20) or an admin hiding it
 * (GEN-10) takes effect immediately, even for URLs that were seen while it
 * was public. A random file name alone is not enough: it only protects URLs
 * nobody has seen yet.
 *
 * - public and not hidden itinerary, owner not deactivated (ACC-12)
 *   -> anyone, including guests
 * - otherwise -> only its owner, or an admin (GEN-10: hidden content stays
 *   visible to its author and admins)
 */
@Injectable()
export class ActivityImageAccessService {
  constructor(
    @InjectModel(Activity.name)
    private readonly activityModel: Model<Activity>,
    @InjectModel(Itinerary.name)
    private readonly itineraryModel: Model<Itinerary>,
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
  ) {}

  /**
   * `getViewer` is only called when the itinerary is not public, so images
   * of public itineraries never cost a login lookup.
   */
  async canView(
    fileName: string,
    getViewer: () => Promise<AuthenticatedUser | null>,
  ): Promise<boolean> {
    const activity = await this.activityModel
      .findOne({ 'images.fileName': fileName })
      .select('itineraryId')
      .lean()
      .exec();
    if (!activity) {
      return false; // not attached to any activity: never served
    }

    const itinerary = await this.itineraryModel
      .findById(activity.itineraryId)
      .select('ownerId visibility isHidden')
      .lean()
      .exec();
    if (!itinerary) {
      return false;
    }

    if (
      itinerary.visibility === ItineraryVisibility.PUBLIC &&
      !itinerary.isHidden &&
      !(await this.isOwnerDeactivated(itinerary.ownerId))
    ) {
      return true;
    }

    const viewer = await getViewer();
    return (
      viewer !== null &&
      (viewer.userId === itinerary.ownerId.toString() ||
        viewer.role === UserRole.ADMIN)
    );
  }

  private async isOwnerDeactivated(ownerId: Types.ObjectId): Promise<boolean> {
    const owner = await this.userModel
      .findById(ownerId)
      .select('status')
      .lean()
      .exec();
    return owner?.status === UserStatus.DEACTIVATED;
  }
}
