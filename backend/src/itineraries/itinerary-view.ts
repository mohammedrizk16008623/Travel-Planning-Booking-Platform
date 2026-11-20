import { Types } from 'mongoose';

import {
  ActivitySource,
  ActivityView,
  sortActivities,
  toActivityView,
} from './activity-view';
import {
  BookingLinkSource,
  BookingLinkView,
  toBookingLinkView,
} from './booking-link-view';
import {
  BudgetEntrySource,
  BudgetEntryView,
  toBudgetEntryView,
  toTransportCostView,
  TransportCostSource,
  TransportCostView,
} from './budget-view';
import { ClonedFrom, ItineraryVisibility } from './schemas/itinerary.schema';

const DAY_MS = 24 * 60 * 60 * 1000;

/** 'YYYY-MM-DD' -> Date at UTC midnight. */
export function parseDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Date -> 'YYYY-MM-DD' (UTC). */
export function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** Minimal shape needed to build a view (works for documents and lean objects). */
export interface ItinerarySource {
  _id: Types.ObjectId;
  ownerId: Types.ObjectId;
  title: string;
  countries: string[];
  startDate: Date;
  visibility: ItineraryVisibility;
  isHidden: boolean;
  days: { _id: Types.ObjectId; cityId: string; notes?: string }[];
  clonedFrom?: ClonedFrom | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DayView {
  id: string;
  dayNumber: number;
  date: string;
  cityId: string;
  notes: string;
}

export interface CityGroupView {
  cityId: string;
  firstDayNumber: number;
  lastDayNumber: number;
  dayCount: number;
  checkIn: string;
  checkOut: string;
  dayIds: string[];
}

/**
 * ITN-05: day N is dated startDate + (N - 1).
 * The number and date come from the array position, never from storage.
 */
export function buildDays(source: ItinerarySource): DayView[] {
  return source.days.map((day, index) => ({
    id: day._id.toString(),
    dayNumber: index + 1,
    date: formatDateOnly(addDays(source.startDate, index)),
    cityId: day.cityId,
    notes: day.notes ?? '',
  }));
}

/**
 * ITN-09: consecutive days in the same city form one group.
 * checkIn/checkOut follow ITN-25 (first day, and the day after the last day).
 */
export function buildCityGroups(
  source: ItinerarySource,
  days: DayView[] = buildDays(source),
): CityGroupView[] {
  const groups: CityGroupView[] = [];
  for (const day of days) {
    const current = groups[groups.length - 1];
    if (current && current.cityId === day.cityId) {
      current.lastDayNumber = day.dayNumber;
      current.dayCount += 1;
      current.dayIds.push(day.id);
      current.checkOut = formatDateOnly(addDays(parseDateOnly(day.date), 1));
    } else {
      groups.push({
        cityId: day.cityId,
        firstDayNumber: day.dayNumber,
        lastDayNumber: day.dayNumber,
        dayCount: 1,
        checkIn: day.date,
        checkOut: formatDateOnly(addDays(parseDateOnly(day.date), 1)),
        dayIds: [day.id],
      });
    }
  }
  return groups;
}

function endDateOf(source: ItinerarySource): string | null {
  return source.days.length === 0
    ? null
    : formatDateOnly(addDays(source.startDate, source.days.length - 1));
}

function clonedFromView(source: ItinerarySource) {
  return source.clonedFrom
    ? {
        itineraryId: source.clonedFrom.itineraryId.toString(),
        authorId: source.clonedFrom.authorId.toString(),
        authorName: source.clonedFrom.authorName,
      }
    : null;
}

/** ITN-03 list row: title, countries, start date, days and visibility. */
export function toItinerarySummary(source: ItinerarySource) {
  return {
    id: source._id.toString(),
    title: source.title,
    countries: source.countries,
    startDate: formatDateOnly(source.startDate),
    endDate: endDateOf(source),
    dayCount: source.days.length,
    visibility: source.visibility,
    isHidden: source.isHidden,
    clonedFrom: clonedFromView(source),
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
  };
}

/** Records attached to an itinerary's days, shown in its detail view. */
export interface ItineraryChildren {
  activities?: ActivitySource[];
  budgetEntries?: BudgetEntrySource[];
  transportCosts?: TransportCostSource[];
  /** ITN-27: owner view only (never shown on public itineraries). */
  bookings?: BookingLinkSource[];
}

function groupByDay<T extends { dayId: Types.ObjectId }>(
  items: T[],
): Map<string, T[]> {
  const byDay = new Map<string, T[]>();
  for (const item of items) {
    const key = item.dayId.toString();
    byDay.set(key, [...(byDay.get(key) ?? []), item]);
  }
  return byDay;
}

/**
 * ITN-03 detail view for the owner: days with derived numbers/dates, each
 * with its activities (ITN-10), budget entries (ITN-14) and transport costs
 * (ITN-16), plus the city groups (ITN-09). Converted totals are in the
 * budget summary, so this view never depends on the exchange-rate API.
 */
export function toItineraryDetail(
  source: ItinerarySource,
  children: ItineraryChildren = {},
) {
  const activitiesByDay = groupByDay(children.activities ?? []);
  const budgetsByDay = groupByDay(children.budgetEntries ?? []);
  const transportByDay = groupByDay(children.transportCosts ?? []);
  const bookingsByDay = groupByDay(children.bookings ?? []);

  const days: (DayView & {
    activities: ActivityView[];
    budgetEntries: BudgetEntryView[];
    transportCosts: TransportCostView[];
    bookings: BookingLinkView[];
  })[] = buildDays(source).map((day) => ({
    ...day,
    activities: sortActivities(activitiesByDay.get(day.id) ?? []).map(
      toActivityView,
    ),
    budgetEntries: (budgetsByDay.get(day.id) ?? []).map(toBudgetEntryView),
    transportCosts: (transportByDay.get(day.id) ?? []).map(toTransportCostView),
    bookings: (bookingsByDay.get(day.id) ?? []).map(toBookingLinkView),
  }));

  return {
    ...toItinerarySummary(source),
    days,
    cityGroups: buildCityGroups(source, days),
  };
}
