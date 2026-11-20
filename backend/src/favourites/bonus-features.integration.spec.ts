import { NotFoundException } from '@nestjs/common';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';

import { AdminAnalyticsService } from '../admin/admin-analytics.service';
import { Airline, AirlineSchema } from '../airlines/schemas/airline.schema';
import {
  FlightBooking,
  FlightBookingSchema,
} from '../flight-bookings/schemas/flight-booking.schema';
import {
  HotelBooking,
  HotelBookingSchema,
} from '../hotel-bookings/schemas/hotel-booking.schema';
import { Hotel, HotelSchema } from '../hotels/schemas/hotel.schema';
import {
  Itinerary,
  ItinerarySchema,
} from '../itineraries/schemas/itinerary.schema';
import { FavouritesService } from './favourites.service';
import {
  Favourite,
  FavouriteSchema,
  FavouriteType,
} from './schemas/favourite.schema';

describe('Optional bonuses BON-01 and BON-02 (real MongoDB)', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let analytics: AdminAnalyticsService;
  let favourites: FavouritesService;
  const raw = (name: string) =>
    moduleRef.get<Model<unknown>>(getModelToken(name)).collection;

  const user = new Types.ObjectId().toString();
  const airlineId = new Types.ObjectId();
  const hotelId = new Types.ObjectId();
  const closedHotelId = new Types.ObjectId();
  const publicItn = new Types.ObjectId();
  const privateItn = new Types.ObjectId();

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: Airline.name, schema: AirlineSchema },
          { name: Hotel.name, schema: HotelSchema },
          { name: FlightBooking.name, schema: FlightBookingSchema },
          { name: HotelBooking.name, schema: HotelBookingSchema },
          { name: Itinerary.name, schema: ItinerarySchema },
          { name: Favourite.name, schema: FavouriteSchema },
        ]),
      ],
      providers: [AdminAnalyticsService, FavouritesService],
    }).compile();
    await moduleRef.get<Model<Favourite>>(getModelToken(Favourite.name)).init();
    analytics = moduleRef.get(AdminAnalyticsService);
    favourites = moduleRef.get(FavouritesService);

    await raw(Airline.name).insertOne({ _id: airlineId, name: 'Nile Air' });
    await raw(Hotel.name).insertMany([
      { _id: hotelId, name: 'Nile View', cityId: 'cairo', isActive: true },
      { _id: closedHotelId, name: 'Closed', cityId: 'cairo', isActive: false },
    ]);
    await raw(Itinerary.name).insertMany([
      {
        _id: publicItn,
        title: 'Japan',
        visibility: 'public',
        isHidden: false,
        ownerId: new Types.ObjectId(),
        countries: ['JP'],
        days: [],
      },
      {
        _id: privateItn,
        title: 'Secret',
        visibility: 'private',
        isHidden: false,
        ownerId: new Types.ObjectId(),
        countries: ['JP'],
        days: [],
      },
    ]);
    const nov = (d: number) => new Date(Date.UTC(2026, 10, d, 12));
    const flight = (status: string, total: number, d: number, refund = 0) => ({
      status,
      totalPrice: total,
      refundAmount: refund,
      confirmedAt: nov(d),
      segments: [{ airlineId, airlineName: 'Old name' }],
    });
    await raw(FlightBooking.name).insertMany([
      flight('Confirmed', 1000, 5),
      flight('Cancelled', 2000, 6, 1500),
      flight('Confirmed', 999, 25), // outside the period
      { ...flight('Pending Payment', 700, 5), confirmedAt: undefined },
    ]);
    await raw(HotelBooking.name).insertMany([
      {
        status: 'Completed',
        totalPrice: 3000,
        refundAmount: 0,
        confirmedAt: nov(7),
        hotelId,
      },
      { status: 'Expired', totalPrice: 400, confirmedAt: nov(7), hotelId },
    ]);
  });

  afterAll(async () => {
    await moduleRef?.close();
    await mongo?.stop();
  });

  it('BON-01: bookings and revenue per provider over the period', async () => {
    const res = await analytics.providerAnalytics({
      from: '2026-11-01',
      to: '2026-11-20',
    });
    expect(res.from).toBe('2026-11-01');
    expect(res.to).toBe('2026-11-20');
    expect(res.totals).toEqual({
      bookings: 3,
      cancelled: 1,
      grossRevenue: 6000,
      refunded: 1500,
      netRevenue: 4500,
    });
    expect(res.providers).toEqual([
      expect.objectContaining({
        providerType: 'hotel',
        providerName: 'Nile View',
        bookings: 1,
        netRevenue: 3000,
      }),
      expect.objectContaining({
        providerType: 'airline',
        providerName: 'Nile Air',
        bookings: 2,
        cancelled: 1,
        grossRevenue: 3000,
        refunded: 1500,
        netRevenue: 1500,
      }),
    ]);

    const airlinesOnly = await analytics.providerAnalytics({
      from: '2026-11-01',
      to: '2026-11-30',
      type: 'airline',
    });
    expect(airlinesOnly.providers).toHaveLength(1);
    expect(airlinesOnly.totals.bookings).toBe(3);

    await expect(
      analytics.providerAnalytics({ from: '2026-11-20', to: '2026-11-01' }),
    ).rejects.toThrow('from must not be after to');
  });

  it('BON-02: save, list, remove; only active hotels and public itineraries', async () => {
    const H = FavouriteType.HOTEL;
    const I = FavouriteType.ITINERARY;
    await favourites.save(user, H, hotelId.toString());
    await favourites.save(user, H, hotelId.toString()); // twice is harmless
    await favourites.save(user, I, publicItn.toString());
    await expect(
      favourites.save(user, H, closedHotelId.toString()),
    ).rejects.toThrow(NotFoundException);
    await expect(
      favourites.save(user, I, privateItn.toString()),
    ).rejects.toThrow(NotFoundException);

    let list = await favourites.list(user, undefined);
    expect(list.meta.totalItems).toBe(2);
    expect(list.items.map((i) => i.type).sort()).toEqual([H, I]);
    expect(list.items.every((i) => i.available)).toBe(true);

    // Made private later: still listed, but unavailable and without details.
    await raw(Itinerary.name).updateOne(
      { _id: publicItn },
      { $set: { visibility: 'private' } },
    );
    list = await favourites.list(user, I);
    expect(list.items).toEqual([
      expect.objectContaining({ available: false, itinerary: null }),
    ]);

    expect(
      (await favourites.list(new Types.ObjectId().toString(), undefined)).items,
    ).toEqual([]);
    await favourites.remove(user, H, hotelId.toString());
    await expect(
      favourites.remove(user, H, hotelId.toString()),
    ).rejects.toThrow(NotFoundException);
    expect((await favourites.list(user, undefined)).meta.totalItems).toBe(1);
  });
});
