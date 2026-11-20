import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import {
  ClientSession,
  Connection,
  Error as MongooseError,
  Model,
  Types,
} from 'mongoose';

import { AuthenticatedUser } from './auth/authenticated-user';
import { CreateItineraryDto } from './dto/create-itinerary.dto';
import { ListItinerariesQueryDto } from './dto/list-itineraries-query.dto';
import { UpdateItineraryDto } from './dto/update-itinerary.dto';
import { ItineraryCascadeService } from './itinerary-cascade.service';
import {
  parseDateOnly,
  toItineraryDetail,
  toItinerarySummary,
} from './itinerary-view';
import { Activity } from './schemas/activity.schema';
import { BudgetEntry } from './schemas/budget-entry.schema';
import { ItineraryBooking } from './schemas/itinerary-booking.schema';
import { Itinerary, ItineraryDocument } from './schemas/itinerary.schema';
import {
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
  RefCity,
  RefCountry,
} from './schemas/reference-data.schema';
import { TransportCost } from './schemas/transport-cost.schema';

/** GEN-05: lists are paginated with a page size of 10. */
export const PAGE_SIZE = 10;

@Injectable()
export class ItinerariesService {
  constructor(
    @InjectModel(Itinerary.name)
    private readonly itineraryModel: Model<Itinerary>,
    @InjectModel(ITINERARY_COUNTRY_MODEL)
    private readonly countryModel: Model<RefCountry>,
    @InjectModel(ITINERARY_CITY_MODEL)
    private readonly cityModel: Model<RefCity>,
    @InjectModel(Activity.name)
    private readonly activityModel: Model<Activity>,
    @InjectModel(BudgetEntry.name)
    private readonly budgetEntryModel: Model<BudgetEntry>,
    @InjectModel(TransportCost.name)
    private readonly transportCostModel: Model<TransportCost>,
    @InjectModel(ItineraryBooking.name)
    private readonly bookingLinkModel: Model<ItineraryBooking>,
    @InjectConnection()
    private readonly connection: Connection,
    private readonly cascade: ItineraryCascadeService,
  ) {}

  /** ITN-01: create a private itinerary owned by the current user. */
  async create(user: AuthenticatedUser, dto: CreateItineraryDto) {
    await this.assertCountriesExist(dto.countries);

    const itinerary = await this.itineraryModel.create({
      ownerId: new Types.ObjectId(user.userId),
      title: dto.title,
      countries: dto.countries,
      startDate: parseDateOnly(dto.startDate),
    });

    return toItineraryDetail(itinerary);
  }

  /** ITN-03: the current user's itineraries, most recently updated first. */
  async findMine(user: AuthenticatedUser, query: ListItinerariesQueryDto) {
    const filter: Record<string, unknown> = {
      ownerId: new Types.ObjectId(user.userId),
    };
    if (query.visibility) {
      filter.visibility = query.visibility;
    }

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

  /** ITN-03: full details of one of the current user's itineraries. */
  async findOneOwned(user: AuthenticatedUser, id: string) {
    const itinerary = await this.getOwnedOrThrow(user, id);
    return this.buildDetail(itinerary);
  }

  /** ITN-01 (title, countries, start date) and ITN-20 (visibility). */
  async update(user: AuthenticatedUser, id: string, dto: UpdateItineraryDto) {
    const itinerary = await this.getOwnedOrThrow(user, id);

    if (dto.countries) {
      await this.assertCountriesExist(dto.countries);
      await this.assertDaysFitCountries(itinerary, dto.countries);
      itinerary.countries = dto.countries;
    }
    if (dto.title !== undefined) {
      itinerary.title = dto.title;
    }
    if (dto.startDate !== undefined) {
      // Day dates are derived, so changing the start date shifts every day.
      itinerary.startDate = parseDateOnly(dto.startDate);
    }
    if (dto.visibility !== undefined) {
      // ITN-20: public search only ever queries visibility=public, so making
      // an itinerary private removes it from search immediately.
      itinerary.visibility = dto.visibility;
    }

    await this.saveOrConflict(itinerary);
    return this.buildDetail(itinerary);
  }

  /**
   * ITN-01: delete an itinerary together with its activities, in one
   * transaction (all or nothing). Image files are deleted only after the
   * commit. Clones made by other users are separate documents with their own
   * activities, so they are unaffected.
   */
  async remove(user: AuthenticatedUser, id: string): Promise<void> {
    const itineraryId = new Types.ObjectId(id);
    let filesToDelete: string[] = [];

    await this.connection.transaction(async (session) => {
      const result = await this.itineraryModel
        .deleteOne({
          _id: itineraryId,
          ownerId: new Types.ObjectId(user.userId),
        })
        .session(session)
        .exec();

      if (result.deletedCount === 0) {
        throw new NotFoundException('Itinerary not found');
      }
      filesToDelete = await this.cascade.deleteForItinerary(
        itineraryId,
        session,
      );
    });

    await this.cascade.removeFiles(filesToDelete);
  }

  /**
   * The owner's detail view with each day's activities. Used by every
   * endpoint that returns a whole itinerary, so they all have one shape.
   */
  async buildDetail(itinerary: ItineraryDocument, includeBookingLinks = true) {
    const filter = { itineraryId: itinerary._id };
    const [activities, budgetEntries, transportCosts, bookings] =
      await Promise.all([
        this.activityModel.find(filter).lean().exec(),
        this.budgetEntryModel.find(filter).lean().exec(),
        this.transportCostModel.find(filter).lean().exec(),
        includeBookingLinks
          ? this.bookingLinkModel
              .find(filter)
              .sort({ createdAt: 1 })
              .lean()
              .exec()
          : [],
      ]);
    return toItineraryDetail(itinerary, {
      activities,
      budgetEntries,
      transportCosts,
      bookings,
    });
  }

  /**
   * Ownership check used by every private itinerary route.
   * Another user's itinerary returns 404 (not 403) so that its existence is
   * not revealed.
   */
  async getOwnedOrThrow(
    user: AuthenticatedUser,
    id: string,
  ): Promise<ItineraryDocument> {
    const itinerary = await this.itineraryModel
      .findOne({ _id: id, ownerId: new Types.ObjectId(user.userId) })
      .exec();

    if (!itinerary) {
      throw new NotFoundException('Itinerary not found');
    }
    return itinerary;
  }

  /**
   * Call INSIDE the transaction that adds something to a day (activity,
   * budget entry, transport cost), before inserting it.
   *
   * Race it prevents: the day is deleted at the same moment. Without this,
   * the new record could be inserted just after the day's records were
   * cleaned up, leaving an orphan that still counts in the budget. This
   * writes to the itinerary ("touch updatedAt, only if the day still
   * exists"); two transactions writing the same itinerary cannot both
   * commit, MongoDB aborts one and Mongoose retries it, and on retry the day
   * is gone, so the request ends with 404 instead of an orphan.
   */
  async lockDayForWrite(
    itinerary: ItineraryDocument,
    dayId: string,
    session: ClientSession,
  ): Promise<void> {
    const touched = await this.itineraryModel
      .updateOne(
        { _id: itinerary._id, ownerId: itinerary.ownerId, 'days._id': dayId },
        { $set: { updatedAt: new Date() } },
        { session, timestamps: false },
      )
      .exec();
    if (touched.matchedCount === 0) {
      throw new NotFoundException('Day not found in this itinerary');
    }
  }

  /**
   * Saves and turns a concurrent-edit VersionError into 409 Conflict.
   * Pass `session` when saving inside a transaction.
   */
  async saveOrConflict(
    itinerary: ItineraryDocument,
    session?: ClientSession,
  ): Promise<void> {
    try {
      await itinerary.save({ session });
    } catch (error) {
      if (error instanceof MongooseError.VersionError) {
        throw new ConflictException(
          'This itinerary was changed by another request. Reload and try again.',
        );
      }
      throw error;
    }
  }

  /** ITN-01 / GEN-12: countries must come from the seeded list. */
  private async assertCountriesExist(codes: string[]): Promise<void> {
    const found = await this.countryModel
      .find({ code: { $in: codes } })
      .select('code')
      .lean()
      .exec();

    const known = new Set(found.map((country) => country.code));
    const unknown = codes.filter((code) => !known.has(code));
    if (unknown.length > 0) {
      throw new BadRequestException(
        `Unknown country code(s): ${unknown.join(', ')}`,
      );
    }
  }

  /**
   * A country cannot be removed while a day is still in one of its cities,
   * otherwise the itinerary would contain a day outside its own countries.
   */
  private async assertDaysFitCountries(
    itinerary: ItineraryDocument,
    countries: string[],
  ): Promise<void> {
    const cityIds = [...new Set(itinerary.days.map((day) => day.cityId))];
    if (cityIds.length === 0) {
      return;
    }

    const cities = await this.cityModel
      .find({ city_id: { $in: cityIds } })
      .select('city_id name country_code')
      .lean()
      .exec();

    const allowed = new Set(countries);
    const outside = cities.filter((city) => !allowed.has(city.country_code));
    if (outside.length > 0) {
      throw new ConflictException(
        `Cannot remove a country that days still use: ${outside
          .map((city) => `${city.name} (${city.country_code})`)
          .join(', ')}`,
      );
    }
  }
}
