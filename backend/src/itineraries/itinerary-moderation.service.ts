import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';

import { ItineraryCascadeService } from './itinerary-cascade.service';
import { Itinerary, ItineraryVisibility } from './schemas/itinerary.schema';

/**
 * GEN-10 hooks for the admin moderation flow (admin module). Hidden
 * itineraries are left out of search and the public view everywhere
 * (PUBLICLY_VISIBLE); their owner still sees them.
 */
@Injectable()
export class ItineraryModerationService {
  constructor(
    @InjectModel(Itinerary.name)
    private readonly itineraryModel: Model<Itinerary>,
    @InjectConnection()
    private readonly connection: Connection,
    private readonly cascade: ItineraryCascadeService,
  ) {}

  /** True if the itinerary exists and anyone may see it (for GEN-09 reports). */
  async isPubliclyVisible(id: Types.ObjectId): Promise<boolean> {
    return (
      (await this.itineraryModel
        .exists({
          _id: id,
          visibility: ItineraryVisibility.PUBLIC,
          isHidden: false,
        })
        .exec()) !== null
    );
  }

  /** Hides (or shows again) any itinerary. 404 if it does not exist. */
  async setHidden(id: Types.ObjectId, isHidden: boolean): Promise<void> {
    const result = await this.itineraryModel
      .updateOne({ _id: id }, { $set: { isHidden } })
      .exec();
    if (result.matchedCount === 0) {
      throw new NotFoundException('Itinerary not found');
    }
  }

  /**
   * Deletes any itinerary with everything attached to it (days, activities,
   * budget entries, transport costs, booking links) in one transaction,
   * then its image files, exactly like the owner's own delete (ITN-01).
   * Clones made by other users are separate and stay.
   */
  async remove(id: Types.ObjectId): Promise<void> {
    let filesToDelete: string[] = [];

    await this.connection.transaction(async (session) => {
      const result = await this.itineraryModel
        .deleteOne({ _id: id }, { session })
        .exec();
      if (result.deletedCount === 0) {
        throw new NotFoundException('Itinerary not found');
      }
      filesToDelete = await this.cascade.deleteForItinerary(id, session);
    });

    await this.cascade.removeFiles(filesToDelete);
  }
}
