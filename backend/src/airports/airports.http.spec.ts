import type { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { ITINERARY_AIRPORT_MODEL } from '../itineraries/schemas/reference-data.schema';
import type { RefAirport } from '../itineraries/schemas/reference-data.schema';
import { AirportsModule } from './airports.module';

describe('GET /api/airports', () => {
  let app: INestApplication<App>;
  const exec = jest.fn<Promise<RefAirport[]>, []>();
  const sort = jest.fn(() => ({ lean: () => ({ exec }) }));
  const select = jest.fn(() => ({ sort }));
  const airportModel = { find: jest.fn(() => ({ select })) };

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AirportsModule] })
      .overrideProvider(getModelToken(ITINERARY_AIRPORT_MODEL))
      .useValue(airportModel)
      .compile();

    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('returns public airport records with the official identifiers and time zones', async () => {
    exec.mockResolvedValueOnce([
      {
        iata_code: 'CAI',
        name: 'Cairo International Airport',
        city_id: 'cairo',
        country_code: 'EG',
        time_zone: 'Africa/Cairo',
      },
      {
        iata_code: 'JFK',
        name: 'John F. Kennedy International Airport',
        city_id: 'new_york',
        country_code: 'US',
        time_zone: 'America/New_York',
      },
    ]);

    await request(app.getHttpServer())
      .get('/api/airports')
      .expect(200)
      .expect([
        {
          iata: 'CAI',
          name: 'Cairo International Airport',
          cityId: 'cairo',
          countryCode: 'EG',
          timeZone: 'Africa/Cairo',
        },
        {
          iata: 'JFK',
          name: 'John F. Kennedy International Airport',
          cityId: 'new_york',
          countryCode: 'US',
          timeZone: 'America/New_York',
        },
      ]);

    expect(airportModel.find).toHaveBeenCalledWith();
    expect(select).toHaveBeenCalledWith(
      'iata_code name city_id country_code time_zone -_id',
    );
    expect(sort).toHaveBeenCalledWith({ iata_code: 1 });
  });

  it('returns an empty array when the reference collection is empty', async () => {
    exec.mockResolvedValueOnce([]);
    await request(app.getHttpServer())
      .get('/api/airports')
      .expect(200)
      .expect([]);
  });

  it('exposes no write route', async () => {
    await request(app.getHttpServer())
      .post('/api/airports')
      .send({ iata: 'CAI' })
      .expect(404);
  });
});
