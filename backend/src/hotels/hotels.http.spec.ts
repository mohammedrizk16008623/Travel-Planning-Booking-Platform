import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { HotelsController } from './hotels.controller';
import { HotelsService } from './hotels.service';

/**
 * Request validation of the hotel routes (guards and service faked):
 * GEN-08 photos only through the upload route, and calendar dates only.
 */
describe('Hotel routes validation (HTTP)', () => {
  let app: INestApplication<App>;
  const service = {
    createHotel: jest.fn(() => Promise.resolve({})),
    updateHotel: jest.fn(() => Promise.resolve({})),
    searchHotels: jest.fn(() => Promise.resolve({ items: [] })),
    addRoomAvailability: jest.fn(() => Promise.resolve({})),
    getAvailableRoomsForHotel: jest.fn(() =>
      Promise.resolve(
        Array.from({ length: 12 }, (_, index) => ({ id: index + 1 })),
      ),
    ),
    getHotelAvailabilityCalendar: jest.fn(() =>
      Promise.resolve(
        Array.from({ length: 12 }, (_, index) => ({ id: index + 1 })),
      ),
    ),
  };
  const allow = {
    canActivate: (ctx: {
      switchToHttp: () => { getRequest: () => { user?: object } };
    }) => {
      ctx.switchToHttp().getRequest().user = { userId: 'u', sessionId: 's' };
      return true;
    },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HotelsController],
      providers: [{ provide: HotelsService, useValue: service }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(allow)
      .overrideGuard(RolesGuard)
      .useValue(allow)
      .compile();
    app = moduleRef.createNestApplication();
    // Same global setup as src/main.ts.
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: false },
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => jest.clearAllMocks());

  const http = () => request(app.getHttpServer());
  const hotel = {
    name: 'Nile View',
    address: 'Corniche',
    cityId: 'cairo',
    countryCode: 'EG',
    description: 'Nice',
    starClass: 4,
  };

  it('creating a hotel with photo URLs is rejected (photos go through the upload route)', async () => {
    await http()
      .post('/api/hotels')
      .send({ ...hotel, photos: ['https://evil.example.com/x.png'] })
      .expect(400);
    await http().post('/api/hotels').send(hotel).expect(201);
  });

  it('editing a hotel cannot set photos', async () => {
    await http()
      .patch('/api/hotels/507f1f77bcf86cd799439011')
      .send({ photos: ['https://evil.example.com/x.png'] })
      .expect(400);
    expect(service.updateHotel).not.toHaveBeenCalled();
  });

  it.each([
    ['a date with a time', `checkIn=2027-01-01T10:00:00Z&checkOut=2027-01-03`],
    ['a malformed date', 'checkIn=01/01/2027&checkOut=2027-01-03'],
  ])('search rejects %s with 400', async (_label, dates) => {
    await http()
      .get(`/api/hotels/search?cityId=cairo&guests=1&${dates}`)
      .expect(400);
    expect(service.searchHotels).not.toHaveBeenCalled();
  });

  it('availability ranges must be calendar dates', async () => {
    await http()
      .post(
        '/api/hotels/507f1f77bcf86cd799439011/rooms/507f1f77bcf86cd799439012/availability',
      )
      .send({ startDate: '2027-01-01T00:00:00Z', endDate: '2027-01-05' })
      .expect(400);
  });

  it.each([
    'rooms/available?checkIn=2027-01-01&checkOut=2027-01-03',
    'availability?startDate=2027-01-01&endDate=2027-01-03',
  ])(
    'paginates the %s list while keeping its array response',
    async (route) => {
      const url = `/api/hotels/507f1f77bcf86cd799439011/${route}`;
      const first = await http()
        .get(url)
        .expect(200)
        .expect('X-Page-Size', '10');
      expect(first.body).toHaveLength(10);
      await http()
        .get(`${url}&page=2`)
        .expect(200, [{ id: 11 }, { id: 12 }])
        .expect('X-Total-Count', '12')
        .expect('X-Total-Pages', '2');
      await http().get(`${url}&page=0`).expect(400);
    },
  );
});
