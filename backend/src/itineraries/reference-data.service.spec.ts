import { Test } from '@nestjs/testing';

import {
  containsPattern,
  ReferenceDataService,
} from './reference-data.service';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
} from './schemas/reference-data.schema';
import { mockQuery } from './testing/mock-query';

describe('containsPattern (safe keyword matching)', () => {
  it('matches case-insensitively anywhere in the text', () => {
    expect(containsPattern('par').test('Paris')).toBe(true);
    expect(containsPattern('NILE').test('Nile cruise')).toBe(true);
  });

  it.each(['.*', '(((', 'a+b', '[x]', '$^', 'c:\\path'])(
    'treats %s as plain text, not a pattern',
    (input) => {
      const pattern = containsPattern(input);
      expect(pattern.test(`before ${input} after`)).toBe(true);
      // ".*" must NOT match arbitrary text.
      expect(pattern.test('completely different')).toBe(false);
    },
  );
});

describe('ReferenceDataService.findLocationsMatching (ITN-21)', () => {
  let service: ReferenceDataService;
  const countryModel = {
    find: jest.fn(() => mockQuery([{ code: 'FR' }])),
  };
  const cityModel = {
    find: jest.fn(() => mockQuery([{ city_id: 'paris' }])),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReferenceDataService,
        { provide: `${ITINERARY_COUNTRY_MODEL}Model`, useValue: countryModel },
        { provide: `${ITINERARY_AIRPORT_MODEL}Model`, useValue: {} },
        { provide: `${ITINERARY_CITY_MODEL}Model`, useValue: cityModel },
      ],
    }).compile();
    service = moduleRef.get(ReferenceDataService);
  });

  it('turns a keyword into matching country codes and city ids', async () => {
    await expect(service.findLocationsMatching('fr')).resolves.toEqual({
      countryCodes: ['FR'],
      cityIds: ['paris'],
    });

    const [countryFilter] = countryModel.find.mock.calls[0] as unknown as [
      { $or: [{ name: RegExp }, { code: string }] },
    ];
    expect(countryFilter.$or[0].name.test('France')).toBe(true);
    expect(countryFilter.$or[1]).toEqual({ code: 'FR' });
  });
});

describe('ReferenceDataService airport lookups (ITN-26)', () => {
  let service: ReferenceDataService;
  const airportModel = {
    find: jest.fn(() =>
      mockQuery([
        {
          iata_code: 'CAI',
          name: 'Cairo International Airport',
          city_id: 'cairo',
        },
      ]),
    ),
    findOne: jest.fn(() =>
      mockQuery({
        iata_code: 'LHR',
        name: 'Heathrow Airport',
        city_id: 'london',
      }),
    ),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReferenceDataService,
        { provide: `${ITINERARY_COUNTRY_MODEL}Model`, useValue: {} },
        { provide: `${ITINERARY_CITY_MODEL}Model`, useValue: {} },
        { provide: `${ITINERARY_AIRPORT_MODEL}Model`, useValue: airportModel },
      ],
    }).compile();
    service = moduleRef.get(ReferenceDataService);
  });

  it('airportsInCity returns the airports of that city', async () => {
    await expect(service.airportsInCity('cairo')).resolves.toEqual([
      { iata: 'CAI', name: 'Cairo International Airport', cityId: 'cairo' },
    ]);
    expect(airportModel.find).toHaveBeenCalledWith({ city_id: 'cairo' });
  });

  it('airportsInCity ignores case (the official LXR row says "Luxor" for city "luxor")', async () => {
    await service.airportsInCity('luxor');
    const query = airportModel.find.mock.results.at(-1)?.value as {
      collation: jest.Mock;
    };
    expect(query.collation).toHaveBeenCalledWith({ locale: 'en', strength: 2 });
  });

  it('findAirport compares in upper case', async () => {
    await expect(service.findAirport(' lhr ')).resolves.toEqual({
      iata: 'LHR',
      name: 'Heathrow Airport',
      cityId: 'london',
    });
    expect(airportModel.findOne).toHaveBeenCalledWith({ iata_code: 'LHR' });
  });

  it('findAirport returns null for an unknown code', async () => {
    airportModel.findOne.mockReturnValueOnce(mockQuery(null) as never);
    await expect(service.findAirport('XYZ')).resolves.toBeNull();
  });
});
