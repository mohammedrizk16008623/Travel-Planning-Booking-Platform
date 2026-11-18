import {
  INestApplication,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import { User, UserRole, UserStatus } from '../../users/schemas/user.schema';
import { ItineraryJwtAuthGuard } from '../auth/jwt-auth.guard';
import { TravelerOnlyGuard } from '../auth/traveler-only.guard';
import { ItinerariesService } from '../itineraries.service';
import { parseDateOnly, toItineraryDetail } from '../itinerary-view';
import { ReferenceDataService } from '../reference-data.service';
import { BudgetCategory } from '../schemas/budget-entry.schema';
import { ItineraryVisibility } from '../schemas/itinerary.schema';
import { TransportMode } from '../schemas/transport-cost.schema';
import { mockQuery } from '../testing/mock-query';
import {
  buildPdfContent,
  formatMoney,
  PlaceNames,
} from './itinerary-pdf-content';
import { ItineraryPdfController } from './itinerary-pdf.controller';
import { ItineraryPdfService, pdfFileName } from './itinerary-pdf.service';
import { renderPdf, toDrawableText } from './render-pdf';

const NAMES: PlaceNames = {
  cities: new Map([
    ['cairo', 'Cairo'],
    ['paris', 'Paris'],
  ]),
  countries: new Map([
    ['EG', 'Egypt'],
    ['FR', 'France'],
  ]),
};

/** A sample itinerary detail: day 1 Cairo, day 2 Paris. */
function sampleDetail(dayCities = ['cairo', 'paris']) {
  const itineraryId = new Types.ObjectId();
  const days = dayCities.map((cityId) => ({
    _id: new Types.ObjectId(),
    cityId,
    notes: '',
  }));
  const base = { itineraryId };
  return toItineraryDetail(
    {
      _id: itineraryId,
      ownerId: new Types.ObjectId(),
      title: 'Egypt & France',
      countries: ['EG', 'FR'],
      startDate: parseDateOnly('2027-03-01'),
      visibility: ItineraryVisibility.PRIVATE,
      isHidden: false,
      days: days.map((d, i) => (i === 0 ? { ...d, notes: 'Arrive' } : d)),
      clonedFrom: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      activities: days.length
        ? [
            {
              ...base,
              _id: new Types.ObjectId(),
              dayId: days[0]._id,
              name: 'Egyptian Museum',
              description: 'Book online',
              time: '14:30',
              cost: { amount: 250, currency: 'EGP' },
              images: [],
            },
          ]
        : [],
      budgetEntries: days.length
        ? [
            {
              ...base,
              _id: new Types.ObjectId(),
              dayId: days[0]._id,
              category: BudgetCategory.IN_CITY_TRANSPORT,
              amount: 40,
              currency: 'EGP',
              note: 'taxi',
            },
          ]
        : [],
      transportCosts:
        days.length > 1
          ? [
              {
                ...base,
                _id: new Types.ObjectId(),
                dayId: days[1]._id,
                mode: TransportMode.FLIGHT,
                fromCityId: 'cairo',
                toCityId: 'paris',
                amount: 30000,
                currency: 'JPY',
              },
            ]
          : [],
    },
  );
}

describe('ITN-28 PDF content', () => {
  it('lists the itinerary with names, dates, activities, budget and transport', () => {
    const lines = buildPdfContent(sampleDetail(), NAMES);

    expect(lines).toEqual([
      { kind: 'title', text: 'Egypt & France' },
      {
        kind: 'subtitle',
        text: 'Egypt, France | Mon, 1 Mar 2027 - Tue, 2 Mar 2027 | 2 days',
      },
      { kind: 'day', text: 'Day 1 | Mon, 1 Mar 2027 | Cairo' },
      { kind: 'note', text: 'Notes: Arrive' },
      { kind: 'section', text: 'Activities' },
      { kind: 'item', text: '14:30  Egyptian Museum - 250.00 EGP' },
      { kind: 'note', text: 'Book online' },
      { kind: 'section', text: 'Budget' },
      { kind: 'item', text: 'In-city transport: 40.00 EGP (taxi)' },
      { kind: 'day', text: 'Day 2 | Tue, 2 Mar 2027 | Paris' },
      { kind: 'section', text: 'Transport' },
      // JPY has no decimals.
      { kind: 'item', text: 'Flight Cairo -> Paris: 30000 JPY' },
    ]);
  });

  it('credits the original author of a clone (ITN-21)', () => {
    const detail = {
      ...sampleDetail(),
      clonedFrom: { itineraryId: 'x', authorId: 'y', authorName: 'Sara' },
    };
    expect(buildPdfContent(detail, NAMES)[2]).toEqual({
      kind: 'subtitle',
      text: "Cloned from Sara's itinerary",
    });
  });

  it('handles an itinerary with no days', () => {
    const lines = buildPdfContent(sampleDetail([]), NAMES);
    expect(lines[1].text).toBe(
      'Egypt, France | Starts Mon, 1 Mar 2027 | 0 days',
    );
    expect(lines[2]).toEqual({ kind: 'note', text: 'No days planned yet.' });
  });
});

describe('ITN-28 PDF safety helpers', () => {
  it.each([
    [12.5, 'JPY', '12.5 JPY'], // Codex: stored precision must be kept
    [12.25, 'JPY', '12.25 JPY'],
    [1500, 'JPY', '1500 JPY'],
    [250, 'EGP', '250.00 EGP'],
    [0.5, 'EUR', '0.50 EUR'],
  ])(
    'formatMoney(%p, %s) shows the stored amount: %s',
    (amount, currency, text) => {
      expect(formatMoney(amount, currency)).toBe(text);
    },
  );

  it('keeps English and Western European text, replaces what cannot be drawn', () => {
    expect(toDrawableText('Café “Nile” – 250 € • ok')).toBe(
      'Café “Nile” – 250 € • ok',
    );
    expect(toDrawableText('مرحبا Cairo')).toBe('????? Cairo');
    expect(toDrawableText('line1\nline2\r\n\tx')).toBe('line1 line2 x');
  });

  it.each([
    ['Egypt trip', 'Egypt trip.pdf'],
    ['Egypt / France 2027!', 'Egypt France 2027.pdf'],
    ['"quoted"\r\nInjected: header', 'quoted Injected header.pdf'],
    ['مرحبا', 'itinerary.pdf'],
    ['a'.repeat(100), `${'a'.repeat(60)}.pdf`],
  ])('file name for %j is %j', (title, expected) => {
    expect(pdfFileName(title)).toBe(expected);
  });
});

describe('ITN-28 PDF rendering (real pdfkit)', () => {
  it('produces a valid PDF', async () => {
    const pdf = await renderPdf(buildPdfContent(sampleDetail(), NAMES), 'Trip');
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.subarray(-6).toString('latin1')).toContain('%%EOF');
  });

  it('a 60-day itinerary flows onto several pages', async () => {
    const detail = sampleDetail(new Array<string>(60).fill('cairo'));
    const pdf = await renderPdf(buildPdfContent(detail, NAMES), 'Long', {
      compress: false,
    });
    const pages = pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? [];
    expect(pages.length).toBeGreaterThan(1);
  });
});

describe('GET /api/itineraries/:id/pdf (HTTP)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;
  const userId = new Types.ObjectId().toString();
  const itinerariesService = {
    getOwnedOrThrow: jest.fn(),
    buildDetail: jest.fn(),
  };
  const referenceData = { namesFor: jest.fn(() => Promise.resolve(NAMES)) };
  const userModel = {
    findById: jest.fn(() =>
      mockQuery({
        _id: new Types.ObjectId(userId),
        name: 'Y',
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        activeSessionId: 'sid',
      }),
    ),
    updateOne: jest.fn(() => Promise.resolve({ matchedCount: 1 })),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      controllers: [ItineraryPdfController],
      providers: [
        ItineraryPdfService,
        ItineraryJwtAuthGuard,
        TravelerOnlyGuard,
        { provide: ItinerariesService, useValue: itinerariesService },
        { provide: ReferenceDataService, useValue: referenceData },
        { provide: `${User.name}Model`, useValue: userModel },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }),
    );
    await app.init();
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    itinerariesService.getOwnedOrThrow.mockResolvedValue({});
    itinerariesService.buildDetail.mockResolvedValue(sampleDetail());
  });

  const cookie = () =>
    `access_token=${jwt.sign({
      sub: userId,
      email: 'y@x.com',
      role: 'user',
      type: 'access',
      sid: 'sid',
    })}`;
  const url = () => `/api/itineraries/${new Types.ObjectId().toString()}/pdf`;
  const http = () => request(app.getHttpServer());

  it('downloads the PDF with a safe file name', async () => {
    const res = await http()
      .get(url())
      .set('Cookie', cookie())
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(200);

    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="Egypt France.pdf"',
    );
    expect((res.body as Buffer).subarray(0, 5).toString('latin1')).toBe(
      '%PDF-',
    );
  });

  it("someone else's itinerary is 404", async () => {
    itinerariesService.getOwnedOrThrow.mockRejectedValue(
      new NotFoundException('Itinerary not found'),
    );
    await http().get(url()).set('Cookie', cookie()).expect(404);
  });

  it('malformed id is 400; no login is 401', async () => {
    await http()
      .get('/api/itineraries/abc/pdf')
      .set('Cookie', cookie())
      .expect(400);
    await http().get(url()).expect(401);
  });
});
