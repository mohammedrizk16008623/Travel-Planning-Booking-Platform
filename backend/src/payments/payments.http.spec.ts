import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';

import { ItineraryJwtAuthGuard } from '../itineraries/auth/jwt-auth.guard';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';

import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { StripeClient } from './stripe.config';
import { BookingType } from './schemas/payment.schema';

describe('PaymentsController (HTTP authentication)', () => {
  let app: INestApplication<App>;
  let jwt: JwtService;

  const userId = new Types.ObjectId().toHexString();
  const bookingId = new Types.ObjectId().toHexString();
  const paymentId = new Types.ObjectId().toHexString();

  let accountStatus = UserStatus.ACTIVE;

  const paymentsService = {
    createPayment: jest.fn(() =>
      Promise.resolve({
        paymentId,
        paymentIntentId: 'pi_test_123',
        clientSecret: 'pi_test_secret',
      }),
    ),
    retryPayment: jest.fn(() =>
      Promise.resolve({
        paymentId,
        paymentIntentId: 'pi_test_123',
        clientSecret: 'pi_test_secret',
      }),
    ),
    getPaymentForUser: jest.fn(() =>
      Promise.resolve({
        paymentId,
        status: 'processing',
      }),
    ),
    processStripeWebhook: jest.fn(),
  };

  const userModel = {
    findById: jest.fn(() => ({
      select: () => ({
        lean: () => ({
          exec: () =>
            Promise.resolve({
              _id: new Types.ObjectId(userId),
              name: 'Test Traveler',
              role: UserRole.USER,
              status: accountStatus,
              activeSessionId: 'payment-test-session',
            }),
        }),
      }),
    })),

    updateOne: jest.fn(() =>
      Promise.resolve({
        acknowledged: true,
        matchedCount: 1,
        modifiedCount: 1,
      }),
    ),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          secret: 'payment-http-test-secret',
        }),
      ],
      controllers: [PaymentsController],
      providers: [
        ItineraryJwtAuthGuard,
        {
          provide: PaymentsService,
          useValue: paymentsService,
        },
        {
          provide: StripeClient,
          useValue: {
            client: {
              webhooks: {
                constructEvent: jest.fn(),
              },
            },
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: () => 'whsec_test_only',
          },
        },
        {
          provide: getModelToken(User.name),
          useValue: userModel,
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication({
      rawBody: true,
    });

    app.use(cookieParser());

    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: {
          enableImplicitConversion: false,
        },
      }),
    );

    await app.init();

    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    accountStatus = UserStatus.ACTIVE;
  });

  const authCookie = () =>
    `access_token=${jwt.sign({
      sub: userId,
      email: 'test@example.com',
      role: 'user',
      type: 'access',
      sid: 'payment-test-session',
    })}`;

  const createBody = {
    bookingType: BookingType.FLIGHT,
    bookingId,
  };

  it('rejects payment creation without authentication', async () => {
    await request(app.getHttpServer())
      .post('/api/payments')
      .send(createBody)
      .expect(401);

    expect(paymentsService.createPayment).not.toHaveBeenCalled();
  });

  it('rejects a revoked session', async () => {
    userModel.updateOne.mockResolvedValueOnce({
      acknowledged: true,
      matchedCount: 0,
      modifiedCount: 0,
    });

    await request(app.getHttpServer())
      .get(`/api/payments/${paymentId}`)
      .set('Cookie', authCookie())
      .expect(401);

    expect(paymentsService.getPaymentForUser).not.toHaveBeenCalled();
  });

  it('rejects payment retry without authentication', async () => {
    await request(app.getHttpServer())
      .post(`/api/payments/${paymentId}/retry`)
      .expect(401);

    expect(paymentsService.retryPayment).not.toHaveBeenCalled();
  });

  it('rejects payment retrieval without authentication', async () => {
    await request(app.getHttpServer())
      .get(`/api/payments/${paymentId}`)
      .expect(401);

    expect(paymentsService.getPaymentForUser).not.toHaveBeenCalled();
  });

  it('rejects invalid authentication tokens', async () => {
    await request(app.getHttpServer())
      .get(`/api/payments/${paymentId}`)
      .set('Cookie', 'access_token=invalid-token')
      .expect(401);
  });

  it('rejects suspended accounts', async () => {
    accountStatus = UserStatus.SUSPENDED;

    await request(app.getHttpServer())
      .get(`/api/payments/${paymentId}`)
      .set('Cookie', authCookie())
      .expect(403);

    expect(paymentsService.getPaymentForUser).not.toHaveBeenCalled();
  });

  it('uses the authenticated user when creating a payment', async () => {
    await request(app.getHttpServer())
      .post('/api/payments')
      .set('Cookie', authCookie())
      .send(createBody)
      .expect(201);

    expect(paymentsService.createPayment).toHaveBeenCalledWith(
      BookingType.FLIGHT,
      bookingId,
      userId,
    );
  });

  it('uses the authenticated user when retrying a payment', async () => {
    await request(app.getHttpServer())
      .post(`/api/payments/${paymentId}/retry`)
      .set('Cookie', authCookie())
      .expect(200);

    expect(paymentsService.retryPayment).toHaveBeenCalledWith(
      paymentId,
      userId,
    );
  });

  it('uses the authenticated user when retrieving a payment', async () => {
    await request(app.getHttpServer())
      .get(`/api/payments/${paymentId}`)
      .set('Cookie', authCookie())
      .expect(200);

    expect(paymentsService.getPaymentForUser).toHaveBeenCalledWith(
      paymentId,
      userId,
    );
  });

  it('keeps the Stripe webhook outside JWT authentication', async () => {
    await request(app.getHttpServer())
      .post('/api/payments/webhook')
      .send({
        id: 'evt_test_123',
      })
      .expect(400);

    // It reached the webhook handler and was rejected for
    // missing Stripe signature, not missing JWT authentication.
    expect(userModel.findById).not.toHaveBeenCalled();
  });
});
