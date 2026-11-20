import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, Types } from 'mongoose';
import type Stripe from 'stripe';
import {
  FlightBooking,
  FlightBookingSchema,
} from '../../flight-bookings/schemas/flight-booking.schema';
import {
  HotelBooking,
  HotelBookingSchema,
} from '../../hotel-bookings/schemas/hotel-booking.schema';
import { NotificationsService } from '../../notifications/notifications.service';
import {
  Notification,
  NotificationSchema,
} from '../../notifications/schemas/notification.schema';

import {
  BookingType,
  Payment,
  PaymentRefundStatus,
  PaymentSchema,
  PaymentStatus,
} from '../schemas/payment.schema';
import { BookingRefund, BookingRefundSchema } from './booking-refund.schema';
import {
  BookingRefundsService,
  REFUNDS_STRIPE,
} from './booking-refunds.service';
import { RefundAuthorizationService } from './refund-authorization.service';
import { RefundReconciliationService } from './refund-reconciliation.service';

/**
 * PAY-03 refunds against a real in-memory MongoDB; only Stripe is faked.
 */
describe('Booking refunds through Stripe (PAY-03)', () => {
  let mongo: MongoMemoryServer;
  let moduleRef: TestingModule;
  let connection: Connection;
  let refunds: BookingRefundsService;
  let reconciliation: RefundReconciliationService;

  let stripeStatus = 'succeeded';
  let refundCounter = 0;
  const createRefund = jest.fn(
    (params: { amount: number }, options: { idempotencyKey: string }) => {
      void params;
      void options;
      return Promise.resolve({
        id: `re_${++refundCounter}`,
        status: stripeStatus,
      });
    },
  );
  const stripe = { refunds: { create: createRefund } };

  const bookingId = new Types.ObjectId().toString();
  const col = (name: string) => connection.collection(name);

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    moduleRef = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: Payment.name, schema: PaymentSchema },
          { name: BookingRefund.name, schema: BookingRefundSchema },
          { name: FlightBooking.name, schema: FlightBookingSchema },
          { name: HotelBooking.name, schema: HotelBookingSchema },
          { name: Notification.name, schema: NotificationSchema },
        ]),
      ],
      providers: [
        BookingRefundsService,
        RefundReconciliationService,
        NotificationsService,
        { provide: REFUNDS_STRIPE, useValue: () => stripe },
        {
          provide: RefundAuthorizationService,
          useValue: {
            assertAuthorized: jest.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile();
    connection = moduleRef.get(getConnectionToken());
    refunds = moduleRef.get(BookingRefundsService);
    reconciliation = moduleRef.get(RefundReconciliationService);
    await Promise.all(
      Object.values(connection.models).map((m) => m.syncIndexes()),
    );
  });

  afterAll(async () => {
    await moduleRef.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    stripeStatus = 'succeeded';
    refundCounter = 0;
    await col('payments').deleteMany({});
    await col('booking_refunds').deleteMany({});
    await col('hotelbookings').deleteMany({});
    await col('notifications').deleteMany({});
  });

  async function payment(extra: Record<string, unknown> = {}) {
    const _id = new Types.ObjectId();
    await col('payments').insertOne({
      _id,
      bookingType: BookingType.HOTEL,
      bookingId,
      stripePaymentIntentId: `pi_${_id.toString()}`,
      amountMinor: 75000, // 750.00 EGP
      currency: 'EGP',
      status: PaymentStatus.SUCCEEDED,
      refundStatus: PaymentRefundStatus.NOT_REQUIRED,
      createdAt: new Date(),
      ...extra,
    });
    return _id;
  }

  const hotelPort = () => refunds.forBookingType(BookingType.HOTEL);
  const refund = (amount: number, reason?: string) =>
    hotelPort().issueRefund({ bookingId, userId: 'u', amount, reason });

  it.each([
    ['pending', 'succeeded', 'Refunded'],
    ['pending', 'failed', 'Failed'],
    ['succeeded', 'failed', 'Failed'],
  ])(
    'projects a verified %s-to-%s refund event and notifies once',
    async (initial, stripeOutcome, finalStatus) => {
      const paymentId = await payment();
      const id = new Types.ObjectId(bookingId);
      const owner = new Types.ObjectId();
      await col('hotelbookings').insertOne({
        _id: id,
        userId: owner,
        status: 'Cancelled',
        refundStatus: initial === 'succeeded' ? 'Refunded' : 'Pending',
      });
      stripeStatus = initial;
      const result = await refund(375);
      const event = {
        id: 're_1',
        payment_intent: `pi_${paymentId.toString()}`,
        amount: 37500,
        currency: 'egp',
        status: stripeOutcome,
      } as Stripe.Refund;

      await expect(
        reconciliation.applyStripeEvent({ ...event, amount: 1 }),
      ).resolves.toBe(false);
      await expect(reconciliation.applyStripeEvent(event)).resolves.toBe(true);
      await expect(reconciliation.applyStripeEvent(event)).resolves.toBe(true);
      await expect(
        reconciliation.applyStripeEvent({ ...event, status: 'pending' }),
      ).resolves.toBe(true);
      if (finalStatus === 'Failed') {
        await expect(
          reconciliation.applyStripeEvent({ ...event, status: 'succeeded' }),
        ).resolves.toBe(true);
      }

      expect(await col('hotelbookings').findOne({ _id: id })).toMatchObject({
        refundStatus: finalStatus,
        refundId: result.refundId,
      });
      const notifications = await col('notifications')
        .find({ userId: owner })
        .toArray();
      expect(notifications).toHaveLength(1);
      expect(notifications[0]).toMatchObject({
        type: 'payment_refund_updated',
        data: { status: finalStatus, amountMinor: 37500, currency: 'EGP' },
      });
    },
  );

  it('refunds the booking payment in minor units and records it', async () => {
    const paymentId = await payment();

    await expect(refund(375)).resolves.toEqual({
      status: 'Refunded',
      refundId: expect.any(String) as string,
    });

    const savedRefund = await col('booking_refunds').findOne({});

    expect(savedRefund).toMatchObject({
      paymentId,
      amountMinor: 37500,
      currency: 'EGP',
      status: 'succeeded',
      stripeRefundId: 're_1',
    });

    const [params, options] = createRefund.mock.calls[0];
    expect(params).toMatchObject({
      payment_intent: `pi_${paymentId.toString()}`,
      amount: 37500,
      metadata: { bookingType: 'hotel', bookingId, reason: 'cancellation' },
    });
    expect(options.idempotencyKey).toMatch(/^booking-refund-/);
    expect(await col('booking_refunds').findOne({})).toMatchObject({
      paymentId,
      amountMinor: 37500,
      currency: 'EGP',
      status: 'succeeded',
      stripeRefundId: 're_1',
    });
  });

  it('keeps the charge currency when refunding a historical payment', async () => {
    const paymentId = await payment({ currency: 'JPY' });

    await expect(refund(375)).resolves.toMatchObject({ status: 'Refunded' });

    expect(createRefund.mock.calls[0][0]).toMatchObject({
      payment_intent: `pi_${paymentId.toString()}`,
      amount: 375,
    });
    expect(await col('booking_refunds').findOne({})).toMatchObject({
      paymentId,
      amountMinor: 375,
      currency: 'JPY',
    });
  });

  it('the same refund asked again (or twice at once) is sent to Stripe once', async () => {
    await payment();

    const first = await refund(100);
    const second = await refund(100);

    expect(first).toEqual({
      status: 'Refunded',
      refundId: expect.any(String) as string,
    });

    expect(second).toEqual(first);
    expect(createRefund).toHaveBeenCalledTimes(1);

    await col('booking_refunds').deleteMany({});
    createRefund.mockClear();
    await Promise.all([refund(100), refund(100)]);
    expect(createRefund).toHaveBeenCalledTimes(1);
    expect(await col('booking_refunds').countDocuments()).toBe(1);
  });

  it('different reasons are separate refunds, but never more than was paid', async () => {
    await payment();

    await expect(refund(200, 'change:0')).resolves.toMatchObject({
      status: 'Refunded',
    });
    await expect(refund(500, 'cancellation')).resolves.toMatchObject({
      status: 'Refunded',
    });
    // 200 + 500 + 100 > 750
    await expect(refund(100, 'change:1')).resolves.toEqual({
      status: 'Failed',
    });
    expect(createRefund).toHaveBeenCalledTimes(2);
  });

  it('does not blindly retry an uncertain Stripe refund', async () => {
    await payment();

    createRefund.mockRejectedValueOnce(new Error('Network connection lost'));

    const first = await refund(100);

    expect(first.status).toBe('Pending');
    expect(first.refundId).toBeDefined();

    const second = await refund(100);

    expect(second).toEqual(first);
    expect(createRefund).toHaveBeenCalledTimes(1);

    const record = await col('booking_refunds').findOne({});

    expect(record).toMatchObject({
      status: 'reconciliation_required',
      amountMinor: 10000,
    });
  });

  it('does not allocate two concurrent refunds beyond payment value', async () => {
    await payment();

    const outcomes = await Promise.all([
      refund(500, 'change:0'),
      refund(500, 'cancellation'),
    ]);

    const records = await col('booking_refunds')
      .find<{ status: string; amountMinor: number }>({})
      .toArray();

    const allocated = records
      .filter((r) => r.status !== 'failed')
      .reduce((sum, r) => sum + r.amountMinor, 0);

    // Original payment is 750.00 EGP.
    expect(allocated).toBeLessThanOrEqual(75000);

    expect(createRefund).toHaveBeenCalledTimes(1);

    expect(outcomes.filter((o) => o.status === 'Refunded')).toHaveLength(1);
  });

  it("Stripe's pending status is reported as Pending", async () => {
    await payment();
    stripeStatus = 'pending';
    await expect(refund(100)).resolves.toMatchObject({ status: 'Pending' });
  });

  it.each([
    ['no payment', null],
    ['a failed payment', { status: PaymentStatus.FAILED }],
    [
      'a payment already refunded after a late payment',
      { refundStatus: PaymentRefundStatus.SUCCEEDED },
    ],
  ])('%s: Failed, nothing sent', async (_label, extra) => {
    if (extra) await payment(extra);
    await expect(refund(100)).resolves.toEqual({ status: 'Failed' });
    expect(createRefund).not.toHaveBeenCalled();
  });

  it('a flight refund never uses a hotel payment with the same id', async () => {
    await payment();
    await expect(
      refunds
        .forBookingType(BookingType.FLIGHT)
        .issueRefund({ bookingId, userId: 'u', amount: 100 }),
    ).resolves.toEqual({ status: 'Failed' });
    expect(createRefund).not.toHaveBeenCalled();
  });
});
