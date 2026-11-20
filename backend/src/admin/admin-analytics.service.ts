import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { Airline } from '../airlines/schemas/airline.schema';
import { FlightBookingStatus } from '../flight-bookings/flight-bookings.constants';
import { FlightBooking } from '../flight-bookings/schemas/flight-booking.schema';
import { HotelBookingStatus } from '../hotel-bookings/hotel-bookings.constants';
import { HotelBooking } from '../hotel-bookings/schemas/hotel-booking.schema';
import { Hotel } from '../hotels/schemas/hotel.schema';
import { PLATFORM_CURRENCY } from '../itineraries/common/platform-currency';
import { AnalyticsQueryDto } from './dto/analytics-query.dto';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Bookings that were paid: confirmed at some point. */
const PAID_FLIGHT = [
  FlightBookingStatus.CONFIRMED,
  FlightBookingStatus.COMPLETED,
  FlightBookingStatus.CANCELLED,
];
const PAID_HOTEL = [
  HotelBookingStatus.CONFIRMED,
  HotelBookingStatus.COMPLETED,
  HotelBookingStatus.CANCELLED,
];

export interface ProviderStats {
  providerType: 'airline' | 'hotel';
  providerId: string;
  providerName: string;
  bookings: number;
  cancelled: number;
  grossRevenue: number;
  refunded: number;
  netRevenue: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * BON-01 (optional): bookings and revenue per airline and hotel over a
 * period. A booking counts in the period it was paid (confirmedAt). Gross
 * revenue is what was paid; refunds of cancelled bookings are subtracted
 * for net revenue.
 */
@Injectable()
export class AdminAnalyticsService {
  constructor(
    @InjectModel(FlightBooking.name)
    private readonly flights: Model<FlightBooking>,
    @InjectModel(HotelBooking.name)
    private readonly hotels: Model<HotelBooking>,
    @InjectModel(Airline.name) private readonly airlines: Model<Airline>,
    @InjectModel(Hotel.name) private readonly hotelProfiles: Model<Hotel>,
  ) {}

  async providerAnalytics(query: AnalyticsQueryDto) {
    const to = query.to ? new Date(`${query.to}T00:00:00.000Z`) : new Date();
    const end = new Date(
      Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()) + DAY_MS,
    );
    const from = query.from
      ? new Date(`${query.from}T00:00:00.000Z`)
      : new Date(end.getTime() - 30 * DAY_MS);
    if (from >= end) {
      throw new BadRequestException('from must not be after to');
    }
    const paidIn = { $gte: from, $lt: end };

    const stats = new Map<string, ProviderStats>();
    const add = (
      providerType: 'airline' | 'hotel',
      id: Types.ObjectId | undefined,
      name: string,
      b: { status: string; totalPrice: number; refundAmount?: number },
      cancelledStatus: string,
    ) => {
      if (!id) return;
      const key = `${providerType}:${id.toString()}`;
      const s = stats.get(key) ?? {
        providerType,
        providerId: id.toString(),
        providerName: name,
        bookings: 0,
        cancelled: 0,
        grossRevenue: 0,
        refunded: 0,
        netRevenue: 0,
      };
      s.bookings += 1;
      if (b.status === cancelledStatus) s.cancelled += 1;
      s.grossRevenue += b.totalPrice ?? 0;
      s.refunded += b.refundAmount ?? 0;
      stats.set(key, s);
    };

    if (query.type !== 'hotel') {
      const rows = await this.flights
        .find({ status: { $in: PAID_FLIGHT }, confirmedAt: paidIn })
        .select('status totalPrice refundAmount segments')
        .lean()
        .exec();
      for (const b of rows) {
        const first = b.segments?.[0];
        add(
          'airline',
          first?.airlineId,
          first?.airlineName ?? '',
          b,
          FlightBookingStatus.CANCELLED,
        );
      }
    }
    if (query.type !== 'airline') {
      const rows = await this.hotels
        .find({ status: { $in: PAID_HOTEL }, confirmedAt: paidIn })
        .select('status totalPrice refundAmount hotelId')
        .lean()
        .exec();
      for (const b of rows) {
        add('hotel', b.hotelId, '', b, HotelBookingStatus.CANCELLED);
      }
    }

    await this.fillNames([...stats.values()]);
    const providers = [...stats.values()]
      .map((s) => ({
        ...s,
        grossRevenue: round2(s.grossRevenue),
        refunded: round2(s.refunded),
        netRevenue: round2(s.grossRevenue - s.refunded),
      }))
      .sort(
        (a, b) =>
          b.netRevenue - a.netRevenue ||
          a.providerName.localeCompare(b.providerName),
      );
    const sum = (k: 'bookings' | 'cancelled' | 'grossRevenue' | 'refunded') =>
      round2(providers.reduce((t, p) => t + p[k], 0));

    return {
      from: from.toISOString().slice(0, 10),
      to: new Date(end.getTime() - DAY_MS).toISOString().slice(0, 10),
      currency: PLATFORM_CURRENCY,
      totals: {
        bookings: sum('bookings'),
        cancelled: sum('cancelled'),
        grossRevenue: sum('grossRevenue'),
        refunded: sum('refunded'),
        netRevenue: round2(sum('grossRevenue') - sum('refunded')),
      },
      providers,
    };
  }

  /** Current provider names (airline names are also snapshotted). */
  private async fillNames(stats: ProviderStats[]) {
    const ids = (type: string) =>
      stats
        .filter((s) => s.providerType === type)
        .map((s) => new Types.ObjectId(s.providerId));
    const [airlines, hotels] = await Promise.all([
      this.airlines
        .find({ _id: { $in: ids('airline') } })
        .select('name')
        .lean()
        .exec(),
      this.hotelProfiles
        .find({ _id: { $in: ids('hotel') } })
        .select('name')
        .lean()
        .exec(),
    ]);
    const names = new Map<string, string>(
      [...airlines, ...hotels].map((p) => [p._id.toString(), p.name]),
    );
    for (const s of stats) {
      s.providerName = names.get(s.providerId) ?? (s.providerName || 'Unknown');
    }
  }
}
