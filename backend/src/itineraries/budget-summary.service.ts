import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { User } from '../users/schemas/user.schema';
import { AuthenticatedUser } from './auth/authenticated-user';
import {
  ExchangeRatesService,
  RatesResult,
} from './exchange-rates/exchange-rates.service';
import {
  convertToMinorUnits,
  crossRate,
  fromMinorUnits,
} from './exchange-rates/money';
import { PLATFORM_CURRENCY } from './common/platform-currency';
import { ItinerariesService } from './itineraries.service';
import { ItineraryBookingsService } from './itinerary-bookings.service';
import { buildCityGroups, buildDays } from './itinerary-view';
import { ReferenceDataService } from './reference-data.service';
import { Activity } from './schemas/activity.schema';
import { BudgetCategory, BudgetEntry } from './schemas/budget-entry.schema';
import { TransportCost } from './schemas/transport-cost.schema';

/** ITN-14 categories in the summary: the 4 daily ones + intercity (ITN-16). */
export const SUMMARY_CATEGORIES = [
  BudgetCategory.FOOD,
  BudgetCategory.ACCOMMODATION,
  BudgetCategory.IN_CITY_TRANSPORT,
  BudgetCategory.ACTIVITIES,
  'intercity_transport',
] as const;
export type SummaryCategory = (typeof SUMMARY_CATEGORIES)[number];

interface CostLine {
  dayId: string;
  category: SummaryCategory;
  amount: number;
  currency: string;
}

type CategoryTotals = Record<SummaryCategory, number>;

function emptyTotals(): CategoryTotals {
  return Object.fromEntries(
    SUMMARY_CATEGORIES.map((category) => [category, 0]),
  ) as CategoryTotals;
}

/**
 * ITN-14 / ITN-18 / ITN-09: the itinerary's total budget, converted into one
 * currency, broken down by category, by day and by city group.
 *
 * Totals include budget entries, activity costs (under "activities") and
 * intercity transport costs (ITN-14). Booking prices are not converted
 * (PAY-04); bookings are not part of the itinerary budget here.
 */
@Injectable()
export class BudgetSummaryService {
  constructor(
    private readonly itinerariesService: ItinerariesService,
    private readonly referenceData: ReferenceDataService,
    private readonly exchangeRates: ExchangeRatesService,
    @InjectModel(Activity.name)
    private readonly activityModel: Model<Activity>,
    @InjectModel(BudgetEntry.name)
    private readonly budgetEntryModel: Model<BudgetEntry>,
    @InjectModel(TransportCost.name)
    private readonly transportCostModel: Model<TransportCost>,
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
    private readonly itineraryBookings: ItineraryBookingsService,
  ) {}

  async getSummary(
    user: AuthenticatedUser,
    itineraryId: string,
    requestedCurrency?: string,
  ) {
    const itinerary = await this.itinerariesService.getOwnedOrThrow(
      user,
      itineraryId,
    );
    const currency = await this.resolveCurrency(user, requestedCurrency);
    const [lines, linkedBookings] = await Promise.all([
      this.loadCostLines(itinerary._id),
      this.itineraryBookings.bookingsForBudget(user.userId, itinerary._id),
    ]);

    // Rates are only needed if something is in another currency, so an
    // itinerary entirely in the display currency never depends on the API.
    const needsRates = lines.some((line) => line.currency !== currency);
    const rates: RatesResult | null = needsRates
      ? await this.exchangeRates.getRates()
      : null;

    const days = buildDays(itinerary);
    const knownDays = new Set(days.map((day) => day.id));

    // Every amount converted and rounded ONCE to whole minor units.
    const total = emptyTotals();
    const perDay = new Map<string, CategoryTotals>(
      days.map((day) => [day.id, emptyTotals()]),
    );
    for (const line of lines) {
      if (!knownDays.has(line.dayId)) {
        continue; // defensive: never count records of a deleted day
      }
      const minor = convertToMinorUnits(
        line.amount,
        line.currency,
        currency,
        rates?.rates ?? null,
      );
      total[line.category] += minor;
      perDay.get(line.dayId)![line.category] += minor;
    }

    const sum = (totals: CategoryTotals) =>
      SUMMARY_CATEGORIES.reduce((acc, category) => acc + totals[category], 0);
    const toMajor = (totals: CategoryTotals) =>
      Object.fromEntries(
        SUMMARY_CATEGORIES.map((category) => [
          category,
          fromMinorUnits(totals[category], currency),
        ]),
      ) as CategoryTotals;

    const dayTotalsMinor = new Map(
      days.map((day) => [day.id, sum(perDay.get(day.id)!)]),
    );

    const sourceCurrencies = [
      ...new Set(lines.map((line) => line.currency)),
    ].filter((code) => code !== currency);

    return {
      itineraryId: itinerary._id.toString(),
      currency,
      total: fromMinorUnits(sum(total), currency),
      byCategory: toMajor(total),
      byDay: days.map((day) => ({
        dayId: day.id,
        dayNumber: day.dayNumber,
        date: day.date,
        cityId: day.cityId,
        total: fromMinorUnits(dayTotalsMinor.get(day.id)!, currency),
        byCategory: toMajor(perDay.get(day.id)!),
      })),
      // ITN-09: each city group's subtotal is the sum of its days.
      byCityGroup: buildCityGroups(itinerary, days).map((group) => ({
        cityId: group.cityId,
        firstDayNumber: group.firstDayNumber,
        lastDayNumber: group.lastDayNumber,
        dayCount: group.dayCount,
        subtotal: fromMinorUnits(
          group.dayIds.reduce((acc, id) => acc + dayTotalsMinor.get(id)!, 0),
          currency,
        ),
      })),
      // ITN-18: "show the rate date". null when no conversion was needed.
      exchangeRates: rates
        ? {
            provider: 'FXRatesAPI',
            rateDate: rates.rateDate,
            fetchedAt: rates.fetchedAt,
            stale: rates.stale,
            used: Object.fromEntries(
              sourceCurrencies.map((code) => [
                code,
                Number(crossRate(code, currency, rates.rates).toFixed(6)),
              ]),
            ),
          }
        : null,
      // ITN-27: linked bookings feed the budget SEPARATELY, in the platform
      // currency and never converted (ITN-18, PAY-04). Only bookings that
      // are still Confirmed or Completed count towards the total.
      bookings: {
        currency: PLATFORM_CURRENCY,
        total: fromMinorUnits(
          linkedBookings
            .filter((booking) => booking.counted)
            .reduce(
              (acc, booking) =>
                acc +
                convertToMinorUnits(
                  booking.amount,
                  PLATFORM_CURRENCY,
                  PLATFORM_CURRENCY,
                  null,
                ),
              0,
            ),
          PLATFORM_CURRENCY,
        ),
        items: linkedBookings.map((booking) => ({
          ...booking,
          dayNumber:
            days.find((day) => day.id === booking.dayId)?.dayNumber ?? null,
        })),
      },
    };
  }

  /** ?currency= if given, otherwise the user's preferred currency (ACC-09). */
  private async resolveCurrency(
    user: AuthenticatedUser,
    requested?: string,
  ): Promise<string> {
    let currency = requested;
    if (!currency) {
      const account = await this.userModel
        .findById(user.userId)
        .select('preferredCurrency')
        .lean()
        .exec();
      currency = account?.preferredCurrency || 'EGP';
    }
    const supported = await this.referenceData.supportedCurrencies();
    if (!supported.includes(currency)) {
      throw new BadRequestException(
        requested
          ? `Unsupported currency: ${currency}. Supported: ${supported.join(', ')}`
          : `Your preferred currency (${currency}) is not supported. Pass ?currency= with one of: ${supported.join(', ')}`,
      );
    }
    return currency;
  }

  private async loadCostLines(
    itineraryId: Types.ObjectId,
  ): Promise<CostLine[]> {
    const filter = { itineraryId };
    const [entries, activities, transport] = await Promise.all([
      this.budgetEntryModel
        .find(filter)
        .select('dayId category amount currency')
        .lean()
        .exec(),
      this.activityModel
        .find({ ...filter, cost: { $ne: null } })
        .select('dayId cost')
        .lean()
        .exec(),
      this.transportCostModel
        .find(filter)
        .select('dayId amount currency')
        .lean()
        .exec(),
    ]);

    return [
      ...entries.map((entry) => ({
        dayId: entry.dayId.toString(),
        category: entry.category,
        amount: entry.amount,
        currency: entry.currency,
      })),
      // ITN-14: activity costs count under "activities".
      ...activities
        .filter((activity) => activity.cost)
        .map((activity) => ({
          dayId: activity.dayId.toString(),
          category: BudgetCategory.ACTIVITIES,
          amount: activity.cost!.amount,
          currency: activity.cost!.currency,
        })),
      ...transport.map((cost) => ({
        dayId: cost.dayId.toString(),
        category: 'intercity_transport' as const,
        amount: cost.amount,
        currency: cost.currency,
      })),
    ];
  }
}
