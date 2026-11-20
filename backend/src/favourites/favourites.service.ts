import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { LIST_PAGE_SIZE } from '../common/list-pagination';
import { Hotel } from '../hotels/schemas/hotel.schema';
import {
  Itinerary,
  ItineraryVisibility,
} from '../itineraries/schemas/itinerary.schema';
import { Favourite, FavouriteType } from './schemas/favourite.schema';

/**
 * BON-02 (optional): a registered user saves hotels and public itineraries
 * to a favourites list. Saving twice is harmless. An item that later goes
 * away (hotel deactivated, itinerary made private, hidden or deleted) stays
 * on the list marked `available: false` so the user can remove it.
 */
@Injectable()
export class FavouritesService {
  constructor(
    @InjectModel(Favourite.name) private readonly favourites: Model<Favourite>,
    @InjectModel(Hotel.name) private readonly hotels: Model<Hotel>,
    @InjectModel(Itinerary.name) private readonly itineraries: Model<Itinerary>,
  ) {}

  async save(userId: string, type: FavouriteType, id: string) {
    const targetId = new Types.ObjectId(id);
    const exists =
      type === FavouriteType.HOTEL
        ? await this.hotels.exists({ _id: targetId, isActive: true })
        : await this.itineraries.exists({
            _id: targetId,
            visibility: ItineraryVisibility.PUBLIC,
            isHidden: { $ne: true },
          });
    if (!exists) {
      throw new NotFoundException(
        type === FavouriteType.HOTEL
          ? 'Hotel not found'
          : 'Public itinerary not found',
      );
    }
    const owner = new Types.ObjectId(userId);
    await this.favourites
      .updateOne(
        { userId: owner, type, targetId },
        { $setOnInsert: { userId: owner, type, targetId } },
        { upsert: true },
      )
      .exec();
    return { type, id, saved: true };
  }

  async remove(userId: string, type: FavouriteType, id: string) {
    const res = await this.favourites
      .deleteOne({
        userId: new Types.ObjectId(userId),
        type,
        targetId: new Types.ObjectId(id),
      })
      .exec();
    if (res.deletedCount !== 1) {
      throw new NotFoundException('This item is not in your favourites');
    }
  }

  async list(userId: string, type: FavouriteType | undefined, page = 1) {
    const filter = {
      userId: new Types.ObjectId(userId),
      ...(type ? { type } : {}),
    };
    const [rows, totalItems] = await Promise.all([
      this.favourites
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * LIST_PAGE_SIZE)
        .limit(LIST_PAGE_SIZE)
        .lean()
        .exec(),
      this.favourites.countDocuments(filter).exec(),
    ]);
    const ids = (t: FavouriteType) =>
      rows.filter((r) => r.type === t).map((r) => r.targetId);
    const [hotels, itineraries] = await Promise.all([
      this.hotels
        .find({ _id: { $in: ids(FavouriteType.HOTEL) } })
        .select(
          'name cityId countryCode starClass averageRating photos isActive',
        )
        .lean()
        .exec(),
      this.itineraries
        .find({ _id: { $in: ids(FavouriteType.ITINERARY) } })
        .select('title countries startDate days visibility isHidden ownerId')
        .lean()
        .exec(),
    ]);
    const hotelById = new Map(hotels.map((h) => [h._id.toString(), h]));
    const itnById = new Map(itineraries.map((i) => [i._id.toString(), i]));

    const items = rows.map((r) => {
      const id = r.targetId.toString();
      const base = { type: r.type, id, savedAt: r.createdAt };
      if (r.type === FavouriteType.HOTEL) {
        const h = hotelById.get(id);
        return {
          ...base,
          available: !!h?.isActive,
          hotel: h
            ? {
                name: h.name,
                cityId: h.cityId,
                countryCode: h.countryCode,
                starClass: h.starClass,
                averageRating: h.averageRating,
                photo: h.photos?.[0] ?? null,
              }
            : null,
        };
      }
      const i = itnById.get(id);
      const visible =
        !!i && i.visibility === ItineraryVisibility.PUBLIC && !i.isHidden;
      return {
        ...base,
        available: visible,
        itinerary:
          i && visible
            ? {
                title: i.title,
                countries: i.countries,
                startDate: i.startDate,
                days: i.days?.length ?? 0,
                authorId: i.ownerId.toString(),
              }
            : null,
      };
    });
    return {
      items,
      meta: {
        page,
        pageSize: LIST_PAGE_SIZE,
        totalItems,
        totalPages: Math.ceil(totalItems / LIST_PAGE_SIZE),
      },
    };
  }
}
