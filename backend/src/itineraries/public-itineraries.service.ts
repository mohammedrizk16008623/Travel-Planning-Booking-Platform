import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';

import { User, UserStatus } from '../users/schemas/user.schema';
import { AuthenticatedUser } from './auth/authenticated-user';
import { PublicSearchQueryDto } from './dto/public-search-query.dto';
import { ItinerariesService, PAGE_SIZE } from './itineraries.service';
import { toItineraryDetail, toItinerarySummary } from './itinerary-view';
import {
  containsPattern,
  ReferenceDataService,
} from './reference-data.service';
import { Activity } from './schemas/activity.schema';
import { BudgetEntry } from './schemas/budget-entry.schema';
import {
  Itinerary,
  ItineraryDocument,
  ItineraryVisibility,
} from './schemas/itinerary.schema';
import { TransportCost } from './schemas/transport-cost.schema';
import { ImageStorageService } from './storage/image-storage.service';

/**
 * The ONLY condition under which another person may see an itinerary
 * (ITN-20, ITN-21, GEN-10). Every query in this service starts from it, so:
 * - setting an itinerary Private removes it from search immediately,
 * - a deleted itinerary is simply gone,
 * - an itinerary hidden by an admin is not shown to anyone else.
 * ACC-12 adds one more: an itinerary whose owner deactivated their account is
 * hidden too (checked separately, the owner's status lives on the user).
 */
const PUBLICLY_VISIBLE = {
  visibility: ItineraryVisibility.PUBLIC,
  isHidden: false,
} as const;

/** The plain data inserted for each cloned activity. */
interface ActivityCopy {
  ownerId: Types.ObjectId;
  itineraryId: Types.ObjectId;
  dayId: Types.ObjectId;
  name: string;
  description: string;
  time: string | null;
  cost: Activity['cost'];
  images: { fileName: string; mimeType: string; size: number }[];
}

/** Shown if the author's account no longer exists. */
const UNKNOWN_AUTHOR = 'Former member';

@Injectable()
export class PublicItinerariesService {
  constructor(
    @InjectModel(Itinerary.name)
    private readonly itineraryModel: Model<Itinerary>,
    @InjectModel(Activity.name)
    private readonly activityModel: Model<Activity>,
    @InjectModel(BudgetEntry.name)
    private readonly budgetEntryModel: Model<BudgetEntry>,
    @InjectModel(TransportCost.name)
    private readonly transportCostModel: Model<TransportCost>,
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
    @InjectConnection()
    private readonly connection: Connection,
    private readonly itinerariesService: ItinerariesService,
    private readonly referenceData: ReferenceDataService,
    private readonly imageStorage: ImageStorageService,
  ) {}

  /**
   * ITN-21: search public itineraries by keyword (title, country or city),
   * filter by duration and by country or city. Guests allowed.
   */
  async search(query: PublicSearchQueryDto) {
    if (
      query.minDays !== undefined &&
      query.maxDays !== undefined &&
      query.minDays > query.maxDays
    ) {
      throw new BadRequestException('minDays cannot be greater than maxDays');
    }

    const conditions: Record<string, unknown>[] = [{ ...PUBLICLY_VISIBLE }];

    if (query.q) {
      const { countryCodes, cityIds } =
        await this.referenceData.findLocationsMatching(query.q);
      conditions.push({
        $or: [
          { title: containsPattern(query.q) },
          { countries: { $in: countryCodes } },
          { 'days.cityId': { $in: cityIds } },
        ],
      });
    }
    if (query.country) {
      conditions.push({ countries: query.country });
    }
    if (query.city) {
      conditions.push({ 'days.cityId': query.city });
    }
    if (query.minDays !== undefined) {
      conditions.push({ $expr: { $gte: [{ $size: '$days' }, query.minDays] } });
    }
    if (query.maxDays !== undefined) {
      conditions.push({ $expr: { $lte: [{ $size: '$days' }, query.maxDays] } });
    }

    // ACC-12: a deactivated user's public itineraries are hidden.
    conditions.push({ ownerId: { $nin: await this.deactivatedOwnerIds() } });

    const filter = { $and: conditions };
    const page = query.page ?? 1;
    const [items, total] = await Promise.all([
      this.itineraryModel
        .find(filter)
        .sort({ updatedAt: -1, _id: -1 })
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .lean()
        .exec(),
      this.itineraryModel.countDocuments(filter).exec(),
    ]);

    return {
      items: items.map((item) => toItinerarySummary(item)),
      page,
      pageSize: PAGE_SIZE,
      total,
      totalPages: Math.ceil(total / PAGE_SIZE),
    };
  }

  /**
   * ITN-21: read-only view of a public itinerary with its author, days,
   * activities and budget. Private, hidden and missing all return 404, so
   * nobody can tell whether a private itinerary exists.
   */
  async findPublic(id: string) {
    const itinerary = await this.itineraryModel
      .findOne({ _id: id, ...PUBLICLY_VISIBLE })
      .lean()
      .exec();
    if (!itinerary || (await this.isOwnerDeactivated(itinerary.ownerId))) {
      throw new NotFoundException('Itinerary not found');
    }

    const filter = { itineraryId: itinerary._id };
    const [activities, budgetEntries, transportCosts, authorName] =
      await Promise.all([
        this.activityModel.find(filter).lean().exec(),
        this.budgetEntryModel.find(filter).lean().exec(),
        this.transportCostModel.find(filter).lean().exec(),
        this.authorName(itinerary.ownerId),
      ]);

    return {
      ...toItineraryDetail(itinerary, {
        activities,
        budgetEntries,
        transportCosts,
      }),
      author: { id: itinerary.ownerId.toString(), name: authorName },
    };
  }

  /**
   * ITN-21: clone a public itinerary into an independent private copy that
   * includes all days, activities (with their images) and budgets, and
   * credits the author of the itinerary that was cloned.
   *
   * Everything is copied in ONE transaction (all or nothing), with new ids
   * for every day and record; each activity, budget entry and transport cost
   * is re-pointed to its day's NEW id. Image files are copied first (files
   * cannot be in a transaction); if the transaction fails, the copies are
   * deleted again so nothing is left behind.
   */
  async clone(user: AuthenticatedUser, id: string) {
    const source = await this.itineraryModel
      .findOne({ _id: id, ...PUBLICLY_VISIBLE })
      .lean()
      .exec();
    if (!source || (await this.isOwnerDeactivated(source.ownerId))) {
      throw new NotFoundException('Itinerary not found');
    }

    const filter = { itineraryId: source._id };
    const [activities, budgetEntries, transportCosts, authorName] =
      await Promise.all([
        this.activityModel.find(filter).lean().exec(),
        this.budgetEntryModel.find(filter).lean().exec(),
        this.transportCostModel.find(filter).lean().exec(),
        this.authorName(source.ownerId),
      ]);

    const ownerId = new Types.ObjectId(user.userId);
    const cloneId = new Types.ObjectId();
    const newDayId = new Map<string, Types.ObjectId>(
      source.days.map((day) => [day._id.toString(), new Types.ObjectId()]),
    );
    const dayOf = (oldDayId: Types.ObjectId) =>
      newDayId.get(oldDayId.toString());

    // Copy image files first; remember them so a failure can undo it.
    const copiedFiles: string[] = [];
    let created: ItineraryDocument | undefined;
    try {
      const activityCopies: ActivityCopy[] = [];
      for (const activity of activities) {
        const dayId = dayOf(activity.dayId);
        if (!dayId) continue; // defensive: never copy records of a deleted day
        const images: ActivityCopy['images'] = [];
        for (const image of activity.images) {
          const copyName = await this.imageStorage.duplicate(image.fileName);
          if (!copyName) continue; // source file missing: nothing to copy
          copiedFiles.push(copyName);
          images.push({
            fileName: copyName,
            mimeType: image.mimeType,
            size: image.size,
          });
        }
        activityCopies.push({
          ownerId,
          itineraryId: cloneId,
          dayId,
          name: activity.name,
          description: activity.description,
          time: activity.time,
          cost: activity.cost,
          images,
        });
      }

      await this.connection.transaction(async (session) => {
        [created] = await this.itineraryModel.create(
          [
            {
              _id: cloneId,
              ownerId,
              title: source.title,
              countries: source.countries,
              startDate: source.startDate,
              visibility: ItineraryVisibility.PRIVATE,
              days: source.days.map((day) => ({
                _id: dayOf(day._id),
                cityId: day.cityId,
                notes: day.notes,
              })),
              clonedFrom: {
                itineraryId: source._id,
                authorId: source.ownerId,
                authorName,
              },
            },
          ],
          { session },
        );
        if (activityCopies.length > 0) {
          await this.activityModel.insertMany(activityCopies, { session });
        }
        const entries = budgetEntries
          .filter((entry) => dayOf(entry.dayId))
          .map((entry) => ({
            ownerId,
            itineraryId: cloneId,
            dayId: dayOf(entry.dayId),
            category: entry.category,
            amount: entry.amount,
            currency: entry.currency,
            note: entry.note,
          }));
        if (entries.length > 0) {
          await this.budgetEntryModel.insertMany(entries, { session });
        }
        const transport = transportCosts
          .filter((cost) => dayOf(cost.dayId))
          .map((cost) => ({
            ownerId,
            itineraryId: cloneId,
            dayId: dayOf(cost.dayId),
            mode: cost.mode,
            fromCityId: cost.fromCityId,
            toCityId: cost.toCityId,
            amount: cost.amount,
            currency: cost.currency,
            note: cost.note,
          }));
        if (transport.length > 0) {
          await this.transportCostModel.insertMany(transport, { session });
        }
      });
    } catch (error) {
      await this.imageStorage.remove(copiedFiles);
      throw error;
    }

    return this.itinerariesService.buildDetail(created!);
  }

  /** ACC-12: accounts are deactivated, never deleted. */
  private async deactivatedOwnerIds(): Promise<Types.ObjectId[]> {
    return this.userModel
      .distinct('_id', { status: UserStatus.DEACTIVATED })
      .exec() as Promise<Types.ObjectId[]>;
  }

  private async isOwnerDeactivated(ownerId: Types.ObjectId): Promise<boolean> {
    const owner = await this.userModel
      .findById(ownerId)
      .select('status')
      .lean()
      .exec();
    return owner?.status === UserStatus.DEACTIVATED;
  }

  private async authorName(ownerId: Types.ObjectId): Promise<string> {
    const author = await this.userModel
      .findById(ownerId)
      .select('name')
      .lean()
      .exec();
    return author?.name ?? UNKNOWN_AUTHOR;
  }
}
