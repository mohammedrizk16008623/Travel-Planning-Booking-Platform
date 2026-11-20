import { Types } from 'mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { PaymentsService } from './payments.service';
import {
  BookingConfirmationStatus,
  BookingType,
  Payment,
  PaymentStatus,
  PaymentRefundStatus,
} from './schemas/payment.schema';
import { BOOKING_PAYMENT_PROVIDER } from './interfaces/booking-payment.interface';
import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { StripeClient } from './stripe.config';
import type Stripe from 'stripe';
import { StripeWebhookEvent } from './schemas/stripe-webhook-event.schema';
import { WebhookEventStatus } from './schemas/stripe-webhook-event.schema';

describe('PaymentsService', () => {
  let service: PaymentsService;

  const exec = jest.fn();

  const mockStripeClient = {
    client: {
      paymentIntents: {
        create: jest.fn(),
        retrieve: jest.fn(),
        cancel: jest.fn(),
      },
      refunds: {
        create: jest.fn(),
        retrieve: jest.fn(),
        list: jest.fn(),
      },
    },
  };

  const mockBookingProvider = {
    getBookingForUser: jest.fn(),
    getPayableBooking: jest.fn(),
    getBookingExpirationState: jest.fn(),
    confirmPaidBooking: jest.fn(),
    expireBookingHold: jest.fn(),
    confirmPaidBookingAtomically: jest.fn(),
  };

  const mockPaymentModel = {
    findById: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    create: jest.fn(),
    updateOne: jest.fn(),
  };

  const mockWebhookEventModel = {
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    create: jest.fn(),
    updateOne: jest.fn(),
  };

  it('creates a Stripe PaymentIntent using trusted booking data', async () => {
    const booking = {
      bookingId: 'booking-123',
      userId: 'user-123',
      status: 'Pending Payment',
      holdExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      policiesAcceptedAt: new Date(),
      amountMinor: 15000,
      currency: 'EGP',
    };

    const payment = {
      id: 'payment-123',
      bookingType: BookingType.FLIGHT,
      bookingId: 'booking-123',
      amountMinor: 15000,
      currency: 'EGP',
      status: PaymentStatus.PENDING,
      stripePaymentIntentId: undefined as string | undefined,
      save: jest.fn().mockResolvedValue(undefined),
    };

    mockBookingProvider.getPayableBooking.mockResolvedValue(booking);

    mockPaymentModel.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    mockPaymentModel.create.mockResolvedValue(payment);

    mockStripeClient.client.paymentIntents.create.mockResolvedValue({
      id: 'pi_test_123',
      client_secret: 'pi_test_secret',
    });

    const result = await service.createPayment(
      BookingType.FLIGHT,
      'booking-123',
      'user-123',
    );

    expect(mockBookingProvider.getPayableBooking).toHaveBeenCalledWith(
      BookingType.FLIGHT,
      'booking-123',
      'user-123',
      true,
    );
    expect(mockPaymentModel.create).toHaveBeenCalledWith(
      expect.objectContaining({
        holdExpiresAt: booking.holdExpiresAt,
        currency: 'EGP',
      }),
    );

    expect(mockStripeClient.client.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 15000,
        currency: 'egp',
        metadata: {
          paymentId: 'payment-123',
          bookingType: BookingType.FLIGHT,
          bookingId: 'booking-123',
        },
      }),
      { idempotencyKey: 'payment-payment-123' },
    );

    expect(payment.stripePaymentIntentId).toBe('pi_test_123');
    expect(payment.status).toBe(PaymentStatus.PROCESSING);
    expect(payment.save).toHaveBeenCalledTimes(1);

    expect(result).toEqual({
      paymentId: 'payment-123',
      paymentIntentId: 'pi_test_123',
      clientSecret: 'pi_test_secret',
      status: PaymentStatus.PROCESSING,
    });
  });

  it.each([BookingType.FLIGHT, BookingType.HOTEL])(
    'rejects a new %s payment in a different currency before calling Stripe',
    async (bookingType) => {
      mockBookingProvider.getPayableBooking.mockResolvedValue({
        bookingId: 'booking-123',
        userId: 'user-123',
        status: 'Pending Payment',
        holdExpiresAt: new Date(Date.now() + 60_000),
        policiesAcceptedAt: new Date(),
        amountMinor: 15000,
        currency: 'USD',
      });
      mockPaymentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.createPayment(bookingType, 'booking-123', 'user-123'),
      ).rejects.toThrow('New booking payments must use EGP');
      expect(mockPaymentModel.create).not.toHaveBeenCalled();
      expect(
        mockStripeClient.client.paymentIntents.create,
      ).not.toHaveBeenCalled();
    },
  );

  it('does not create another PaymentIntent for an active payment', async () => {
    mockBookingProvider.getPayableBooking.mockResolvedValue({
      bookingId: 'booking-123',
      userId: 'user-123',
      status: 'Pending Payment',
      holdExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      policiesAcceptedAt: new Date(),
      amountMinor: 15000,
      currency: 'USD',
    });

    mockPaymentModel.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        id: 'existing-payment',
        status: PaymentStatus.PROCESSING,
      }),
    });

    await expect(
      service.createPayment(BookingType.FLIGHT, 'booking-123', 'user-123'),
    ).rejects.toThrow(ConflictException);

    expect(
      mockStripeClient.client.paymentIntents.create,
    ).not.toHaveBeenCalled();
  });

  it('returns a conflict if another request reserved the payment first', async () => {
    mockBookingProvider.getPayableBooking.mockResolvedValue({
      bookingId: 'booking-123',
      userId: 'user-123',
      status: 'Pending Payment',
      holdExpiresAt: new Date(Date.now() + 60_000),
      policiesAcceptedAt: new Date(),
      amountMinor: 15000,
      currency: 'EGP',
    });
    mockPaymentModel.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });
    mockPaymentModel.create.mockRejectedValueOnce({ code: 11000 });

    await expect(
      service.createPayment(BookingType.FLIGHT, 'booking-123', 'user-123'),
    ).rejects.toThrow('An active payment already exists for this booking');
    expect(
      mockStripeClient.client.paymentIntents.create,
    ).not.toHaveBeenCalled();
  });

  it('reuses the existing PaymentIntent when checkout restarts after a failure', async () => {
    const paymentId = new Types.ObjectId().toString();
    mockBookingProvider.getPayableBooking.mockResolvedValue({
      bookingId: 'booking-123',
      userId: 'user-123',
      status: 'Pending Payment',
      holdExpiresAt: new Date(Date.now() + 60_000),
      policiesAcceptedAt: new Date(),
      amountMinor: 15000,
      currency: 'USD',
    });
    mockPaymentModel.findOne.mockReturnValue({
      exec: jest
        .fn()
        .mockResolvedValue({ id: paymentId, status: PaymentStatus.FAILED }),
    });
    const retry = jest.spyOn(service, 'retryPayment').mockResolvedValue({
      paymentId,
      paymentIntentId: 'pi_existing',
      clientSecret: 'pi_existing_secret',
      status: 'requires_payment_method',
    });
    try {
      await expect(
        service.createPayment(BookingType.FLIGHT, 'booking-123', 'user-123'),
      ).resolves.toMatchObject({ paymentId, paymentIntentId: 'pi_existing' });
      expect(retry).toHaveBeenCalledWith(paymentId, 'user-123');
      expect(
        mockStripeClient.client.paymentIntents.create,
      ).not.toHaveBeenCalled();
    } finally {
      retry.mockRestore();
    }
  });

  it('preserves the payment reservation when Stripe outcome is uncertain', async () => {
    const booking = {
      bookingId: 'booking-123',
      userId: 'user-123',
      status: 'Pending Payment',
      holdExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      policiesAcceptedAt: new Date(),
      amountMinor: 15000,
      currency: 'EGP',
    };

    const payment = {
      id: 'payment-uncertain-123',
      status: PaymentStatus.PENDING,
      save: jest.fn().mockResolvedValue(undefined),
    };

    mockBookingProvider.getPayableBooking.mockResolvedValue(booking);

    mockPaymentModel.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    mockPaymentModel.create.mockResolvedValue(payment);

    mockStripeClient.client.paymentIntents.create.mockRejectedValue(
      new Error('Stripe request timed out'),
    );

    await expect(
      service.createPayment(BookingType.FLIGHT, 'booking-123', 'user-123'),
    ).rejects.toThrow('Stripe request timed out');

    expect(payment.status).toBe(PaymentStatus.RECONCILIATION_REQUIRED);
    expect(payment.save).toHaveBeenCalledTimes(1);
  });

  it('does not create another PaymentIntent when MongoDB persistence fails', async () => {
    const booking = {
      bookingId: 'booking-123',
      userId: 'user-123',
      status: 'Pending Payment',
      holdExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      policiesAcceptedAt: new Date(),
      amountMinor: 15000,
      currency: 'EGP',
    };

    const payment = {
      id: 'payment-save-failed',
      status: PaymentStatus.PENDING,
      stripePaymentIntentId: undefined as string | undefined,
      save: jest
        .fn()
        .mockRejectedValue(new Error('MongoDB temporarily unavailable')),
    };

    mockBookingProvider.getPayableBooking.mockResolvedValue(booking);

    mockPaymentModel.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    mockPaymentModel.create.mockResolvedValue(payment);

    mockStripeClient.client.paymentIntents.create.mockResolvedValue({
      id: 'pi_test_save_failed',
      client_secret: 'pi_test_secret',
    });

    await expect(
      service.createPayment(BookingType.FLIGHT, 'booking-123', 'user-123'),
    ).rejects.toThrow('MongoDB temporarily unavailable');

    expect(mockStripeClient.client.paymentIntents.create).toHaveBeenCalledTimes(
      1,
    );
    expect(payment.stripePaymentIntentId).toBe('pi_test_save_failed');
  });

  it('reuses the existing payment when recovering an interrupted request', async () => {
    const booking = {
      bookingId: 'booking-123',
      userId: 'user-123',
      status: 'Pending Payment',
      holdExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      policiesAcceptedAt: new Date(),
      amountMinor: 15000,
      currency: 'USD',
    };

    const existingPayment = {
      id: '507f1f77bcf86cd799439011',
      bookingType: BookingType.FLIGHT,
      bookingId: 'booking-123',
      amountMinor: 15000,
      currency: 'USD',
      status: PaymentStatus.RECONCILIATION_REQUIRED,
      createdAt: new Date(Date.now() - 60 * 1000),
      stripePaymentIntentId: undefined as string | undefined,
      save: jest.fn().mockResolvedValue(undefined),
    };

    mockBookingProvider.getPayableBooking.mockResolvedValue(booking);

    mockPaymentModel.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue(existingPayment),
    });

    mockPaymentModel.findOneAndUpdate
      .mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          ...existingPayment,
          status: PaymentStatus.RECONCILING,
          recoveryToken: 'claimed-recovery-token',
          recoveryLeaseExpiresAt: new Date(Date.now() + 60_000),
        }),
      })
      .mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          ...existingPayment,
          status: PaymentStatus.PROCESSING,
          stripePaymentIntentId: 'pi_recovered_123',
        }),
      });

    mockStripeClient.client.paymentIntents.create.mockResolvedValue({
      id: 'pi_recovered_123',
      client_secret: 'pi_recovered_secret',
      amount: 15000,
      currency: 'usd',
      status: 'requires_payment_method',
      metadata: {
        paymentId: '507f1f77bcf86cd799439011',
        bookingType: BookingType.FLIGHT,
        bookingId: 'booking-123',
      },
    });

    await expect(
      service.createPayment(BookingType.FLIGHT, 'booking-123', 'user-123'),
    ).resolves.toEqual({
      paymentId: '507f1f77bcf86cd799439011',
      paymentIntentId: 'pi_recovered_123',
      clientSecret: 'pi_recovered_secret',
      status: PaymentStatus.PROCESSING,
    });

    expect(mockPaymentModel.create).not.toHaveBeenCalled();

    expect(mockStripeClient.client.paymentIntents.create).toHaveBeenCalledWith(
      expect.any(Object),
      { idempotencyKey: 'payment-507f1f77bcf86cd799439011' },
    );
  });

  it('atomically claims a payment requiring reconciliation', async () => {
    const paymentId = '507f1f77bcf86cd799439011';

    const claimedPayment = {
      id: paymentId,
      status: PaymentStatus.RECONCILING,
      recoveryToken: 'generated-token',
    };

    const exec = jest.fn().mockResolvedValue(claimedPayment);

    mockPaymentModel.findOneAndUpdate.mockReturnValue({ exec });

    const result = await service.claimPaymentRecovery(paymentId);

    expect(result).not.toBeNull();
    expect(result?.payment).toEqual(claimedPayment);
    expect(result?.recoveryToken).toEqual(expect.any(String));

    expect(mockPaymentModel.findOneAndUpdate).toHaveBeenCalledTimes(1);

    const call = mockPaymentModel.findOneAndUpdate.mock.calls[0] as [
      {
        _id: { toString(): string };
        $or: Array<{ status: PaymentStatus }>;
      },
      {
        $set: {
          status: PaymentStatus;
          recoveryToken: string;
          recoveryLeaseExpiresAt: Date;
        };
      },
      { new: boolean },
    ];

    const [filter, update, options] = call;

    expect(filter._id.toString()).toBe(paymentId);
    expect(filter.$or).toEqual(
      expect.arrayContaining([
        { status: PaymentStatus.RECONCILIATION_REQUIRED },
      ]),
    );

    expect(update.$set.status).toBe(PaymentStatus.RECONCILING);
    expect(update.$set.recoveryToken).toBe(result?.recoveryToken);
    expect(update.$set.recoveryLeaseExpiresAt).toBeInstanceOf(Date);
    expect(options).toEqual({ new: true });
  });

  it('returns null when recovery is already claimed', async () => {
    const paymentId = '507f1f77bcf86cd799439011';

    mockPaymentModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    const result = await service.claimPaymentRecovery(paymentId);

    expect(result).toBeNull();
    expect(mockPaymentModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('allows reclaiming a payment with an expired recovery lease', async () => {
    const paymentId = '507f1f77bcf86cd799439011';

    const claimedPayment = {
      id: paymentId,
      status: PaymentStatus.RECONCILING,
      recoveryToken: 'new-recovery-token',
    };

    mockPaymentModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(claimedPayment),
    });

    const result = await service.claimPaymentRecovery(paymentId);

    expect(result).not.toBeNull();

    const calls = mockPaymentModel.findOneAndUpdate.mock.calls as unknown as [
      [
        {
          $or: Array<{
            status: PaymentStatus;
            recoveryLeaseExpiresAt?: {
              $lte: Date;
            };
          }>;
        },
        unknown,
        unknown,
      ],
    ];

    const filter = calls[0][0];

    expect(filter.$or).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          status: PaymentStatus.RECONCILING,
          recoveryLeaseExpiresAt: {
            $lte: expect.any(Date) as Date,
          },
        }),
      ]),
    );
  });

  it('completes payment recovery when the recovery token is valid', async () => {
    const paymentId = '507f1f77bcf86cd799439011';
    const recoveryToken = 'valid-recovery-token';

    mockPaymentModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        id: paymentId,
        status: PaymentStatus.PROCESSING,
        stripePaymentIntentId: 'pi_recovered_123',
      }),
    });

    const result = await service.completePaymentRecovery(
      paymentId,
      recoveryToken,
      'pi_recovered_123',
    );

    expect(result).toBe(true);
    expect(mockPaymentModel.findOneAndUpdate).toHaveBeenCalledTimes(1);

    expect(mockPaymentModel.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: expect.anything() as unknown,
        status: PaymentStatus.RECONCILING,
        recoveryToken,
        recoveryLeaseExpiresAt: expect.objectContaining({
          $gt: expect.any(Date) as unknown,
        }) as unknown,
      }),
      expect.objectContaining({
        $set: {
          status: PaymentStatus.PROCESSING,
          stripePaymentIntentId: 'pi_recovered_123',
        },
        $unset: {
          recoveryToken: '',
          recoveryLeaseExpiresAt: '',
        },
      }),
      { new: true },
    );
  });

  it('rejects recovery completion when the token is stale', async () => {
    const paymentId = '507f1f77bcf86cd799439011';

    mockPaymentModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    const result = await service.completePaymentRecovery(
      paymentId,
      'stale-token',
      'pi_recovered_123',
    );

    expect(result).toBe(false);
  });

  it('rejects invalid payment IDs before claiming recovery', async () => {
    const result = await service.claimPaymentRecovery('invalid-id');

    expect(result).toBeNull();
    expect(mockPaymentModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('preserves recovery ownership when Stripe fails during reconciliation', async () => {
    const paymentId = '507f1f77bcf86cd799439011';

    const booking = {
      bookingId: 'booking-123',
      userId: 'user-123',
      status: 'Pending Payment',
      holdExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      policiesAcceptedAt: new Date(),
      amountMinor: 15000,
      currency: 'USD',
    };

    const existingPayment = {
      id: paymentId,
      bookingType: BookingType.FLIGHT,
      bookingId: 'booking-123',
      amountMinor: 15000,
      currency: 'USD',
      status: PaymentStatus.RECONCILIATION_REQUIRED,
      createdAt: new Date(Date.now() - 60_000),
      stripePaymentIntentId: undefined,
    };

    mockBookingProvider.getPayableBooking.mockResolvedValue(booking);

    mockPaymentModel.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue(existingPayment),
    });

    mockPaymentModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        ...existingPayment,
        status: PaymentStatus.RECONCILING,
        recoveryToken: 'recovery-token',
        recoveryLeaseExpiresAt: new Date(Date.now() + 60_000),
      }),
    });

    mockStripeClient.client.paymentIntents.create.mockRejectedValue(
      new Error('Stripe connection timed out'),
    );

    await expect(
      service.createPayment(BookingType.FLIGHT, 'booking-123', 'user-123'),
    ).rejects.toThrow('Stripe connection timed out');

    expect(mockPaymentModel.create).not.toHaveBeenCalled();
    expect(mockPaymentModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  describe('processStripeWebhook', () => {
    it('ignores unsupported Stripe events without querying MongoDB', async () => {
      const event = {
        id: 'evt_unsupported',
        type: 'customer.created',
      } as Stripe.Event;

      const result = await service.processStripeWebhook(event);

      expect(result).toEqual({
        received: true,
        processed: false,
      });

      expect(mockPaymentModel.findOne).not.toHaveBeenCalled();
    });

    it('rejects an unknown Stripe PaymentIntent', async () => {
      const event = {
        id: 'evt_unknown',
        type: 'payment_intent.succeeded',
        data: {
          object: {
            id: 'pi_unknown',
            object: 'payment_intent',
          },
        },
      } as Stripe.Event;

      mockPaymentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(service.processStripeWebhook(event)).rejects.toThrow(
        ConflictException,
      );

      expect(mockPaymentModel.findOne).toHaveBeenCalledWith({
        stripePaymentIntentId: 'pi_unknown',
      });
    });

    it('rejects a succeeded webhook when Stripe received less than the booking total', async () => {
      const paymentId = '507f1f77bcf86cd799439011';

      const payment = {
        id: paymentId,
        stripePaymentIntentId: 'pi_test_123',
        bookingType: BookingType.FLIGHT,
        bookingId: 'booking-123',
        amountMinor: 15000,
        currency: 'USD',
        status: PaymentStatus.PROCESSING,
      };

      const event = {
        id: 'evt_wrong_received_amount',
        type: 'payment_intent.succeeded',
        data: {
          object: {
            id: 'pi_test_123',
            object: 'payment_intent',
            amount: 15000,
            amount_received: 10000,
            currency: 'usd',
            status: 'succeeded',
            metadata: {
              paymentId,
              bookingType: BookingType.FLIGHT,
              bookingId: 'booking-123',
            },
          },
        },
      } as unknown as Stripe.Event;

      mockPaymentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(payment),
      });

      await expect(service.processStripeWebhook(event)).rejects.toThrow(
        'Stripe received a different amount than the booking total',
      );

      expect(mockPaymentModel.findOne).toHaveBeenCalledWith({
        stripePaymentIntentId: 'pi_test_123',
      });
    });

    it('rejects webhook events with a mismatched payment amount', async () => {
      const paymentId = '507f1f77bcf86cd799439011';

      const payment = {
        id: paymentId,
        stripePaymentIntentId: 'pi_test_123',
        bookingType: BookingType.FLIGHT,
        bookingId: 'booking-123',
        amountMinor: 15000,
        currency: 'USD',
        status: PaymentStatus.PROCESSING,
      };

      const event = {
        id: 'evt_wrong_amount',
        type: 'payment_intent.succeeded',
        data: {
          object: {
            id: 'pi_test_123',
            object: 'payment_intent',
            amount: 10000,
            currency: 'usd',
            metadata: {
              paymentId,
              bookingType: BookingType.FLIGHT,
              bookingId: 'booking-123',
            },
          },
        },
      } as unknown as Stripe.Event;

      mockPaymentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(payment),
      });

      await expect(service.processStripeWebhook(event)).rejects.toThrow(
        ConflictException,
      );

      expect(mockPaymentModel.findOne).toHaveBeenCalledWith({
        stripePaymentIntentId: 'pi_test_123',
      });
    });

    it('rejects a succeeded event with a non-succeeded PaymentIntent', async () => {
      const paymentId = '507f1f77bcf86cd799439011';

      const payment = {
        id: paymentId,
        stripePaymentIntentId: 'pi_test_123',
        bookingType: BookingType.FLIGHT,
        bookingId: 'booking-123',
        amountMinor: 15000,
        currency: 'USD',
        status: PaymentStatus.PROCESSING,
      };

      const event = {
        id: 'evt_invalid_status',
        type: 'payment_intent.succeeded',
        data: {
          object: {
            id: 'pi_test_123',
            object: 'payment_intent',
            amount: 15000,
            currency: 'usd',
            status: 'requires_payment_method',
            metadata: {
              paymentId,
              bookingType: BookingType.FLIGHT,
              bookingId: 'booking-123',
            },
          },
        },
      } as unknown as Stripe.Event;

      mockPaymentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(payment),
      });

      await expect(service.processStripeWebhook(event)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  it('claims a new Stripe webhook event', async () => {
    mockWebhookEventModel.findOneAndUpdate.mockImplementation(
      (_filter: unknown, update: { $set: { processingToken: string } }) => ({
        exec: jest.fn().mockResolvedValue({
          stripeEventId: 'evt_test_123',
          status: WebhookEventStatus.PROCESSING,
          processingToken: update.$set.processingToken,
        }),
      }),
    );

    const result = await service.claimWebhookEvent(
      'evt_test_123',
      'payment_intent.succeeded',
      'pi_test_123',
    );

    expect(result.outcome).toBe('claimed');

    if (result.outcome !== 'claimed') {
      throw new Error('Expected webhook event to be claimed');
    }

    expect(typeof result.processingToken).toBe('string');
    expect(result.processingToken.length).toBeGreaterThan(0);
  });

  it('does not claim an already-existing webhook event', async () => {
    mockWebhookEventModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockRejectedValue({
        code: 11000,
        message: 'E11000 duplicate key error',
      }),
    });

    mockWebhookEventModel.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        status: WebhookEventStatus.COMPLETED,
      }),
    });

    const result = await service.claimWebhookEvent(
      'evt_existing_123',
      'payment_intent.succeeded',
      'pi_test_123',
    );

    expect(result).toEqual({ outcome: 'completed' });
  });

  it('does not claim a webhook event being processed elsewhere', async () => {
    mockWebhookEventModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockRejectedValue({ code: 11000 }),
    });

    mockWebhookEventModel.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        status: WebhookEventStatus.PROCESSING,
        processingLeaseExpiresAt: new Date(Date.now() + 60_000),
      }),
    });

    const result = await service.claimWebhookEvent(
      'evt_busy_123',
      'payment_intent.succeeded',
      'pi_test_123',
    );

    expect(result).toEqual({ outcome: 'busy' });
  });

  it('confirms the booking and completes a successful payment webhook', async () => {
    jest
      .spyOn(service, 'claimPaymentWebhook')
      .mockResolvedValue('test-payment-lock');

    jest.spyOn(service, 'releasePaymentWebhook').mockResolvedValue(true);

    const paymentId = new Types.ObjectId();
    const paymentIntentId = 'pi_success_test';
    const bookingId = new Types.ObjectId().toHexString();

    const payment = {
      _id: paymentId,
      id: paymentId.toHexString(),
      bookingType: BookingType.FLIGHT,
      bookingId,
      stripePaymentIntentId: paymentIntentId,
      amountMinor: 5000,
      currency: 'USD',
      status: PaymentStatus.PROCESSING,
    };

    const intent = {
      id: paymentIntentId,
      object: 'payment_intent',
      amount: 5000,
      amount_received: 5000,
      currency: 'usd',
      status: 'succeeded',
      metadata: {
        paymentId: paymentId.toHexString(),
        bookingType: BookingType.FLIGHT,
        bookingId,
      },
    };

    mockPaymentModel.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue(payment),
    });

    mockWebhookEventModel.findOneAndUpdate.mockImplementation(
      (_filter: unknown, update: { $set: { processingToken: string } }) => ({
        exec: jest.fn().mockResolvedValue({
          processingToken: update.$set.processingToken,
        }),
      }),
    );

    mockPaymentModel.updateOne.mockResolvedValue({ modifiedCount: 1 });
    mockPaymentModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        ...payment,
        status: PaymentStatus.SUCCEEDED,
        bookingConfirmationStatus: BookingConfirmationStatus.PENDING,
      }),
    });
    mockWebhookEventModel.updateOne.mockResolvedValue({ modifiedCount: 1 });
    mockBookingProvider.confirmPaidBookingAtomically.mockResolvedValue(
      'confirmed',
    );

    const event = {
      id: 'evt_success_test',
      type: 'payment_intent.succeeded',
      data: { object: intent },
    } as unknown as Stripe.Event;

    const result = await service.processStripeWebhook(event);

    expect(result).toEqual({ received: true, processed: true });

    const paidTerms = { amountMinor: 5000, currency: 'USD' };
    expect(
      mockBookingProvider.confirmPaidBookingAtomically,
    ).toHaveBeenCalledWith(
      BookingType.FLIGHT,
      bookingId,
      paymentIntentId,
      paidTerms,
    );

    expect(mockPaymentModel.updateOne).toHaveBeenNthCalledWith(
      1,
      {
        _id: paymentId,
        status: {
          $in: [PaymentStatus.PROCESSING, PaymentStatus.FAILED],
        },
      },
      {
        $set: {
          status: PaymentStatus.SUCCEEDED,
          bookingConfirmationStatus: BookingConfirmationStatus.PENDING,
        },
      },
    );

    expect(mockPaymentModel.updateOne).toHaveBeenNthCalledWith(
      2,
      {
        _id: paymentId,
        status: PaymentStatus.SUCCEEDED,
        bookingConfirmationStatus: {
          $ne: BookingConfirmationStatus.CONFIRMED,
        },
      },
      {
        $set: {
          bookingConfirmationStatus: BookingConfirmationStatus.CONFIRMED,
        },
      },
    );

    expect(mockWebhookEventModel.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeEventId: 'evt_success_test',
        status: WebhookEventStatus.PROCESSING,
      }),
      expect.objectContaining({
        $set: { status: WebhookEventStatus.COMPLETED },
      }),
    );
  });

  it('preserves payment success when booking confirmation fails', async () => {
    jest
      .spyOn(service, 'claimPaymentWebhook')
      .mockResolvedValue('test-payment-lock');

    jest.spyOn(service, 'releasePaymentWebhook').mockResolvedValue(true);

    const paymentId = new Types.ObjectId();
    const bookingId = new Types.ObjectId().toHexString();
    const paymentIntentId = 'pi_booking_failure_test';

    const payment = {
      _id: paymentId,
      id: paymentId.toHexString(),
      bookingType: BookingType.FLIGHT,
      bookingId,
      stripePaymentIntentId: paymentIntentId,
      amountMinor: 5000,
      currency: 'USD',
      status: PaymentStatus.PROCESSING,
      bookingConfirmationStatus: BookingConfirmationStatus.NOT_REQUIRED,
    };

    const intent = {
      id: paymentIntentId,
      object: 'payment_intent',
      amount: 5000,
      amount_received: 5000,
      currency: 'usd',
      status: 'succeeded',
      metadata: {
        paymentId: paymentId.toHexString(),
        bookingType: BookingType.FLIGHT,
        bookingId,
      },
    };

    mockPaymentModel.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue(payment),
    });

    mockWebhookEventModel.findOneAndUpdate.mockImplementation(
      (_filter: unknown, update: { $set: { processingToken: string } }) => ({
        exec: jest.fn().mockResolvedValue({
          processingToken: update.$set.processingToken,
        }),
      }),
    );

    mockPaymentModel.updateOne.mockResolvedValue({
      matchedCount: 1,
      modifiedCount: 1,
    });

    mockPaymentModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        ...payment,
        status: PaymentStatus.SUCCEEDED,
        bookingConfirmationStatus: BookingConfirmationStatus.PENDING,
      }),
    });

    mockBookingProvider.confirmPaidBookingAtomically.mockRejectedValue(
      new Error('Booking service unavailable'),
    );

    mockWebhookEventModel.updateOne.mockResolvedValue({
      matchedCount: 1,
      modifiedCount: 1,
    });

    const event = {
      id: 'evt_booking_failure_test',
      type: 'payment_intent.succeeded',
      data: { object: intent },
    } as unknown as Stripe.Event;

    await expect(service.processStripeWebhook(event)).rejects.toThrow(
      'Booking service unavailable',
    );

    const webhookUpdateCall = mockWebhookEventModel.updateOne.mock.calls[0] as [
      {
        stripeEventId: string;
        status: WebhookEventStatus;
        processingToken: string;
      },
      {
        $set: {
          status: WebhookEventStatus;
          errorMessage: string;
        };
      },
    ];

    expect(webhookUpdateCall[0].stripeEventId).toBe('evt_booking_failure_test');
    expect(webhookUpdateCall[0].status).toBe(WebhookEventStatus.PROCESSING);
    expect(typeof webhookUpdateCall[0].processingToken).toBe('string');

    expect(webhookUpdateCall[1].$set).toEqual({
      status: WebhookEventStatus.FAILED,
      errorMessage: 'Booking service unavailable',
    });

    expect(
      mockBookingProvider.confirmPaidBookingAtomically,
    ).toHaveBeenCalledTimes(1);

    expect(mockWebhookEventModel.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeEventId: 'evt_booking_failure_test',
        status: WebhookEventStatus.PROCESSING,
      }),
      expect.objectContaining({
        $set: {
          status: WebhookEventStatus.FAILED,
          errorMessage: 'Booking service unavailable',
        },
      }),
    );
  });

  it('never confirms an expired booking after Stripe payment succeeds', async () => {
    jest
      .spyOn(service, 'claimPaymentWebhook')
      .mockResolvedValue('test-payment-lock');

    jest.spyOn(service, 'releasePaymentWebhook').mockResolvedValue(true);

    const paymentId = new Types.ObjectId();
    const bookingId = new Types.ObjectId().toHexString();
    const paymentIntentId = 'pi_booking_failure_test';

    const payment = {
      _id: paymentId,
      id: paymentId.toHexString(),
      bookingType: BookingType.FLIGHT,
      bookingId,
      stripePaymentIntentId: paymentIntentId,
      amountMinor: 5000,
      currency: 'USD',
      status: PaymentStatus.PROCESSING,
      bookingConfirmationStatus: BookingConfirmationStatus.NOT_REQUIRED,
    };

    const intent = {
      id: paymentIntentId,
      object: 'payment_intent',
      amount: 5000,
      amount_received: 5000,
      currency: 'usd',
      status: 'succeeded',
      metadata: {
        paymentId: paymentId.toHexString(),
        bookingType: BookingType.FLIGHT,
        bookingId,
      },
    };

    mockPaymentModel.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue(payment),
    });

    mockWebhookEventModel.findOneAndUpdate.mockImplementation(
      (_filter: unknown, update: { $set: { processingToken: string } }) => ({
        exec: jest.fn().mockResolvedValue({
          processingToken: update.$set.processingToken,
        }),
      }),
    );

    mockPaymentModel.updateOne.mockResolvedValue({
      matchedCount: 1,
      modifiedCount: 1,
    });

    mockPaymentModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        ...payment,
        status: PaymentStatus.SUCCEEDED,
        bookingConfirmationStatus: BookingConfirmationStatus.PENDING,
      }),
    });

    mockBookingProvider.confirmPaidBookingAtomically.mockResolvedValue(
      'expired',
    );

    mockWebhookEventModel.updateOne.mockResolvedValue({
      matchedCount: 1,
      modifiedCount: 1,
    });
    mockStripeClient.client.refunds.list.mockResolvedValue({
      data: [],
      has_more: false,
    });
    mockStripeClient.client.refunds.create.mockResolvedValue({
      id: 're_expired_booking',
      payment_intent: paymentIntentId,
      amount: 5000,
      currency: 'usd',
      status: 'succeeded',
      metadata: {
        paymentId: paymentId.toHexString(),
        purpose: 'expired_booking',
      },
    });

    const event = {
      id: 'evt_booking_failure_test',
      type: 'payment_intent.succeeded',
      data: { object: intent },
    } as unknown as Stripe.Event;

    await expect(service.processStripeWebhook(event)).resolves.toEqual({
      received: true,
      processed: true,
    });

    expect(
      mockBookingProvider.confirmPaidBookingAtomically,
    ).toHaveBeenCalledTimes(1);
    expect(mockBookingProvider.confirmPaidBooking).not.toHaveBeenCalled();
    expect(mockStripeClient.client.refunds.create).toHaveBeenCalledWith(
      {
        payment_intent: paymentIntentId,
        amount: 5000,
        metadata: {
          paymentId: paymentId.toHexString(),
          purpose: 'expired_booking',
        },
      },
      { idempotencyKey: `expired-booking-refund-${paymentId.toHexString()}` },
    );
    expect(mockPaymentModel.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: paymentId }),
      { $set: { refundStatus: PaymentRefundStatus.REQUIRED } },
    );
    expect(mockPaymentModel.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: paymentId,
        webhookProcessingToken: 'test-payment-lock',
      }),
      {
        $set: {
          refundStatus: PaymentRefundStatus.SUCCEEDED,
          stripeRefundId: 're_expired_booking',
        },
      },
    );
    const confirmationWrites = mockPaymentModel.updateOne.mock.calls.filter(
      (call: unknown[]) =>
        (
          call[1] as {
            $set?: { bookingConfirmationStatus?: BookingConfirmationStatus };
          }
        ).$set?.bookingConfirmationStatus ===
        BookingConfirmationStatus.CONFIRMED,
    );
    expect(confirmationWrites).toHaveLength(0);
  });

  describe('expired booking refund recovery', () => {
    const paymentId = new Types.ObjectId();
    const paymentIntentId = 'pi_refund_recovery';
    const base = {
      _id: paymentId,
      id: paymentId.toHexString(),
      bookingType: BookingType.FLIGHT,
      bookingId: 'expired-booking',
      amountMinor: 5000,
      currency: 'USD',
      stripePaymentIntentId: paymentIntentId,
      status: PaymentStatus.SUCCEEDED,
      bookingConfirmationStatus: BookingConfirmationStatus.PENDING,
      refundStatus: PaymentRefundStatus.REQUESTING,
    };

    beforeEach(() => {
      jest
        .spyOn(service, 'claimPaymentWebhook')
        .mockResolvedValue('refund-lock');
      jest.spyOn(service, 'releasePaymentWebhook').mockResolvedValue(true);
      mockPaymentModel.updateOne.mockResolvedValue({
        matchedCount: 1,
        modifiedCount: 1,
      });
    });

    it('recovers an existing Stripe refund without issuing a duplicate', async () => {
      mockPaymentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(base),
      });
      mockStripeClient.client.refunds.list.mockResolvedValue({
        data: [
          {
            id: 're_existing',
            payment_intent: paymentIntentId,
            amount: 5000,
            currency: 'usd',
            status: 'succeeded',
            metadata: {
              paymentId: paymentId.toHexString(),
              purpose: 'expired_booking',
            },
          },
        ],
        has_more: false,
      });

      await expect(
        service.recoverExpiredBookingRefund(paymentId.toHexString()),
      ).resolves.toBe(PaymentRefundStatus.SUCCEEDED);
      expect(mockStripeClient.client.refunds.create).not.toHaveBeenCalled();
      expect(mockPaymentModel.updateOne).toHaveBeenCalledWith(
        expect.objectContaining({ webhookProcessingToken: 'refund-lock' }),
        {
          $set: {
            refundStatus: PaymentRefundStatus.SUCCEEDED,
            stripeRefundId: 're_existing',
          },
        },
      );
    });

    it('refuses another Stripe POST after an uncertain prior request', async () => {
      mockPaymentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(base),
      });
      mockStripeClient.client.refunds.list.mockResolvedValue({
        data: [],
        has_more: false,
      });

      await expect(
        service.recoverExpiredBookingRefund(paymentId.toHexString()),
      ).rejects.toThrow('Uncertain refund requires reconciliation');
      expect(mockStripeClient.client.refunds.create).not.toHaveBeenCalled();
    });

    it('rechecks a known pending refund without requesting another', async () => {
      mockPaymentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          ...base,
          refundStatus: PaymentRefundStatus.PENDING,
          stripeRefundId: 're_pending',
        }),
      });
      mockStripeClient.client.refunds.retrieve.mockResolvedValue({
        id: 're_pending',
        payment_intent: paymentIntentId,
        amount: 5000,
        currency: 'usd',
        status: 'succeeded',
        metadata: {
          paymentId: paymentId.toHexString(),
          purpose: 'expired_booking',
        },
      });

      await expect(
        service.recoverExpiredBookingRefund(paymentId.toHexString()),
      ).resolves.toBe(PaymentRefundStatus.SUCCEEDED);
      expect(mockStripeClient.client.refunds.create).not.toHaveBeenCalled();
    });
  });

  it('recovers a failed webhook without creating another Stripe PaymentIntent', async () => {
    jest
      .spyOn(service, 'claimPaymentWebhook')
      .mockResolvedValue('test-payment-lock');

    jest.spyOn(service, 'releasePaymentWebhook').mockResolvedValue(true);

    const paymentId = new Types.ObjectId();
    const bookingId = new Types.ObjectId().toHexString();
    const paymentIntentId = 'pi_recovery_test';
    const eventId = 'evt_recovery_test';

    const payment = {
      _id: paymentId,
      id: paymentId.toHexString(),
      bookingType: BookingType.FLIGHT,
      bookingId,
      stripePaymentIntentId: paymentIntentId,
      amountMinor: 5000,
      currency: 'USD',
      status: PaymentStatus.PROCESSING,
      bookingConfirmationStatus: BookingConfirmationStatus.NOT_REQUIRED,
    };

    let webhookStatus = WebhookEventStatus.PROCESSING;

    const intent = {
      id: paymentIntentId,
      object: 'payment_intent',
      amount: 5000,
      amount_received: 5000,
      currency: 'usd',
      status: 'succeeded',
      metadata: {
        paymentId: payment.id,
        bookingType: BookingType.FLIGHT,
        bookingId,
      },
    };

    const event = {
      id: eventId,
      type: 'payment_intent.succeeded',
      data: { object: intent },
    } as unknown as Stripe.Event;

    // Return the latest payment state on every database read.
    mockPaymentModel.findOne.mockImplementation(() => ({
      exec: jest.fn().mockImplementation(() => Promise.resolve({ ...payment })),
    }));

    mockPaymentModel.findById.mockImplementation(() => ({
      exec: jest.fn().mockImplementation(() => Promise.resolve({ ...payment })),
    }));

    // Simulate successful webhook claims with unique tokens.
    mockWebhookEventModel.findOneAndUpdate.mockImplementation(
      (_filter: unknown, update: { $set: { processingToken: string } }) => ({
        exec: jest.fn().mockResolvedValue({
          processingToken: update.$set.processingToken,
        }),
      }),
    );

    // Simulate the payment database updates.
    mockPaymentModel.updateOne.mockImplementation(
      (
        _filter: unknown,
        update: {
          $set: {
            status?: PaymentStatus;
            bookingConfirmationStatus?: BookingConfirmationStatus;
          };
        },
      ) => {
        if (update.$set.status !== undefined) {
          // A repeated success event must not regress the payment.
          if (payment.status === PaymentStatus.SUCCEEDED) {
            return Promise.resolve({ matchedCount: 0, modifiedCount: 0 });
          }

          payment.status = update.$set.status;
        }

        if (update.$set.bookingConfirmationStatus !== undefined) {
          payment.bookingConfirmationStatus =
            update.$set.bookingConfirmationStatus;
        }

        return Promise.resolve({ matchedCount: 1, modifiedCount: 1 });
      },
    );

    mockWebhookEventModel.updateOne.mockImplementation(
      (_filter: unknown, update: { $set: { status: WebhookEventStatus } }) => {
        webhookStatus = update.$set.status;

        return { matchedCount: 1, modifiedCount: 1 };
      },
    );

    // First booking confirmation fails; second succeeds.
    mockBookingProvider.confirmPaidBookingAtomically
      .mockRejectedValueOnce(new Error('Booking service unavailable'))
      .mockResolvedValueOnce('confirmed');

    // FIRST DELIVERY: Payment succeeds, booking fails.
    await expect(service.processStripeWebhook(event)).rejects.toThrow(
      'Booking service unavailable',
    );

    expect(payment.status).toBe(PaymentStatus.SUCCEEDED);
    expect(payment.bookingConfirmationStatus).toBe(
      BookingConfirmationStatus.PENDING,
    );
    expect(webhookStatus).toBe(WebhookEventStatus.FAILED);

    // SECOND DELIVERY: Retry booking confirmation.
    const result = await service.processStripeWebhook(event);

    expect(result).toEqual({
      received: true,
      processed: true,
    });

    expect(payment.status).toBe(PaymentStatus.SUCCEEDED);
    expect(payment.bookingConfirmationStatus).toBe(
      BookingConfirmationStatus.CONFIRMED,
    );
    expect(webhookStatus).toBe(WebhookEventStatus.COMPLETED);

    expect(
      mockBookingProvider.confirmPaidBookingAtomically,
    ).toHaveBeenCalledTimes(2);

    expect(mockWebhookEventModel.findOneAndUpdate).toHaveBeenCalledTimes(2);

    expect(
      mockStripeClient.client.paymentIntents.create,
    ).not.toHaveBeenCalled();
  });

  it('ignores an outdated payment failure when Stripe reports success', async () => {
    jest
      .spyOn(service, 'claimPaymentWebhook')
      .mockResolvedValue('test-payment-lock');

    jest.spyOn(service, 'releasePaymentWebhook').mockResolvedValue(true);

    const paymentId = new Types.ObjectId();
    const bookingId = new Types.ObjectId().toHexString();
    const paymentIntentId = 'pi_stale_failure_test';

    const payment = {
      _id: paymentId,
      id: paymentId.toHexString(),
      bookingType: BookingType.FLIGHT,
      bookingId,
      stripePaymentIntentId: paymentIntentId,
      amountMinor: 5000,
      currency: 'USD',
      status: PaymentStatus.PROCESSING,
    };

    const intent = {
      id: paymentIntentId,
      object: 'payment_intent',
      amount: 5000,
      currency: 'usd',
      status: 'requires_payment_method',
      metadata: {
        paymentId: payment.id,
        bookingType: BookingType.FLIGHT,
        bookingId,
      },
    };

    const event = {
      id: 'evt_stale_failure_test',
      type: 'payment_intent.payment_failed',
      data: { object: intent },
    } as unknown as Stripe.Event;

    mockPaymentModel.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue(payment),
    });

    mockPaymentModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue(payment),
    });

    mockWebhookEventModel.findOneAndUpdate.mockImplementation(
      (_filter: unknown, update: { $set: { processingToken: string } }) => ({
        exec: jest.fn().mockResolvedValue({
          processingToken: update.$set.processingToken,
        }),
      }),
    );

    mockStripeClient.client.paymentIntents.retrieve.mockResolvedValue({
      id: paymentIntentId,
      status: 'succeeded',
    });

    mockWebhookEventModel.updateOne.mockResolvedValue({
      matchedCount: 1,
      modifiedCount: 1,
    });

    const result = await service.processStripeWebhook(event);

    expect(result).toEqual({
      received: true,
      processed: false,
    });

    expect(
      mockStripeClient.client.paymentIntents.retrieve,
    ).toHaveBeenCalledWith(paymentIntentId);

    expect(mockPaymentModel.updateOne).not.toHaveBeenCalled();
    expect(
      mockBookingProvider.confirmPaidBookingAtomically,
    ).not.toHaveBeenCalled();

    expect(mockWebhookEventModel.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeEventId: 'evt_stale_failure_test',
        status: WebhookEventStatus.PROCESSING,
      }),
      expect.objectContaining({
        $set: {
          status: WebhookEventStatus.COMPLETED,
        },
      }),
    );
  });

  it('does not regress payment state for an outdated cancellation event', async () => {
    jest
      .spyOn(service, 'claimPaymentWebhook')
      .mockResolvedValue('test-payment-lock');

    jest.spyOn(service, 'releasePaymentWebhook').mockResolvedValue(true);

    const paymentId = new Types.ObjectId();
    const bookingId = new Types.ObjectId().toHexString();
    const paymentIntentId = 'pi_stale_cancellation_test';

    const payment = {
      _id: paymentId,
      id: paymentId.toHexString(),
      bookingType: BookingType.FLIGHT,
      bookingId,
      stripePaymentIntentId: paymentIntentId,
      amountMinor: 5000,
      currency: 'USD',
      status: PaymentStatus.SUCCEEDED,
      bookingConfirmationStatus: BookingConfirmationStatus.CONFIRMED,
    };

    const intent = {
      id: paymentIntentId,
      object: 'payment_intent',
      amount: 5000,
      currency: 'usd',
      status: 'canceled',
      metadata: {
        paymentId: payment.id,
        bookingType: BookingType.FLIGHT,
        bookingId,
      },
    };

    const event = {
      id: 'evt_stale_cancellation_test',
      type: 'payment_intent.canceled',
      data: { object: intent },
    } as unknown as Stripe.Event;

    mockPaymentModel.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue(payment),
    });

    mockPaymentModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue(payment),
    });

    mockWebhookEventModel.findOneAndUpdate.mockImplementation(
      (_filter: unknown, update: { $set: { processingToken: string } }) => ({
        exec: jest.fn().mockResolvedValue({
          processingToken: update.$set.processingToken,
        }),
      }),
    );

    mockStripeClient.client.paymentIntents.retrieve.mockResolvedValue({
      id: paymentIntentId,
      status: 'succeeded',
    });

    mockWebhookEventModel.updateOne.mockResolvedValue({
      matchedCount: 1,
      modifiedCount: 1,
    });

    const result = await service.processStripeWebhook(event);

    expect(result).toEqual({
      received: true,
      processed: false,
    });

    expect(mockPaymentModel.updateOne).not.toHaveBeenCalled();
    expect(
      mockBookingProvider.confirmPaidBookingAtomically,
    ).not.toHaveBeenCalled();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Payment-level webhook locking', () => {
    it('acquires a lock on an available payment', async () => {
      const paymentId = new Types.ObjectId();

      mockPaymentModel.findOneAndUpdate.mockImplementation(
        (
          _filter: unknown,
          update: { $set: { webhookProcessingToken: string } },
        ) => ({
          exec: jest.fn().mockResolvedValue({
            _id: paymentId,
            webhookProcessingToken: update.$set.webhookProcessingToken,
          }),
        }),
      );

      const token = await service.claimPaymentWebhook(paymentId);

      expect(typeof token).toBe('string');
      expect(token).not.toBeNull();

      expect(mockPaymentModel.findOneAndUpdate).toHaveBeenCalledTimes(1);

      const filter: unknown = (
        mockPaymentModel.findOneAndUpdate.mock.calls as unknown[][]
      )[0]?.[0];

      expect(filter).toEqual({
        _id: paymentId,
        $or: [
          { webhookProcessingToken: { $exists: false } },
          { webhookProcessingToken: null },
          {
            webhookProcessingLeaseExpiresAt: {
              $lte: expect.any(Date) as Date,
            },
          },
        ],
      });
    });

    it('rejects a lock when another worker owns the payment', async () => {
      const paymentId = new Types.ObjectId();

      mockPaymentModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const token = await service.claimPaymentWebhook(paymentId);

      expect(token).toBeNull();
    });

    it('releases a lock only when its ownership token matches', async () => {
      const paymentId = new Types.ObjectId();
      const token = 'owner-token';

      mockPaymentModel.updateOne.mockResolvedValue({
        matchedCount: 1,
        modifiedCount: 1,
      });

      const released = await service.releasePaymentWebhook(paymentId, token);

      expect(released).toBe(true);

      expect(mockPaymentModel.updateOne).toHaveBeenCalledWith(
        {
          _id: paymentId,
          webhookProcessingToken: token,
        },
        {
          $unset: {
            webhookProcessingToken: '',
            webhookProcessingLeaseExpiresAt: '',
          },
        },
      );
    });

    it('allows a worker to reclaim an expired payment lock', async () => {
      const paymentId = new Types.ObjectId();

      mockPaymentModel.findOneAndUpdate.mockImplementation(
        (
          _filter: unknown,
          update: { $set: { webhookProcessingToken: string } },
        ) => ({
          exec: jest.fn().mockResolvedValue({
            _id: paymentId,
            webhookProcessingToken: update.$set.webhookProcessingToken,
          }),
        }),
      );

      const token = await service.claimPaymentWebhook(paymentId);

      expect(typeof token).toBe('string');

      const filter = (
        mockPaymentModel.findOneAndUpdate.mock.calls as unknown[][]
      )[0]?.[0] as {
        $or: Array<{
          webhookProcessingLeaseExpiresAt?: { $lte: Date };
        }>;
      };

      const leaseCondition = filter.$or.find(
        (condition) => condition.webhookProcessingLeaseExpiresAt !== undefined,
      );

      expect(
        leaseCondition?.webhookProcessingLeaseExpiresAt?.$lte,
      ).toBeInstanceOf(Date);
    });
  });

  beforeEach(async () => {
    jest.clearAllMocks();

    mockPaymentModel.findOne.mockReset();
    mockPaymentModel.create.mockReset();
    mockStripeClient.client.paymentIntents.create.mockReset();
    mockBookingProvider.getPayableBooking.mockReset();
    mockBookingProvider.getBookingForUser.mockReset();
    mockPaymentModel.findOneAndUpdate.mockReset();
    mockPaymentModel.updateOne.mockReset();
    mockWebhookEventModel.findOne.mockReset();
    mockWebhookEventModel.findOneAndUpdate.mockReset();
    mockWebhookEventModel.create.mockReset();
    mockWebhookEventModel.updateOne.mockReset();
    mockPaymentModel.findById.mockReset();
    mockStripeClient.client.paymentIntents.retrieve.mockReset();
    mockStripeClient.client.paymentIntents.cancel.mockReset();
    mockStripeClient.client.refunds.create.mockReset();
    mockStripeClient.client.refunds.retrieve.mockReset();
    mockStripeClient.client.refunds.list.mockReset();
    mockBookingProvider.getBookingExpirationState.mockReset();
    mockBookingProvider.confirmPaidBookingAtomically.mockReset();
    mockBookingProvider.confirmPaidBookingAtomically.mockResolvedValue(
      'confirmed',
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        {
          provide: getModelToken(Payment.name),
          useValue: mockPaymentModel,
        },
        {
          provide: BOOKING_PAYMENT_PROVIDER,
          useValue: mockBookingProvider,
        },
        {
          provide: StripeClient,
          useValue: mockStripeClient,
        },
        {
          provide: getModelToken(StripeWebhookEvent.name),
          useValue: mockWebhookEventModel,
        },
      ],
    }).compile();

    service = module.get<PaymentsService>(PaymentsService);
  });

  it('finds a payment by ID', async () => {
    const payment = { _id: 'payment-123', status: 'pending' };

    exec.mockResolvedValue(payment);
    mockPaymentModel.findById.mockReturnValue({ exec });

    const result = await service.findById('payment-123');

    expect(mockPaymentModel.findById).toHaveBeenCalledWith('payment-123');
    expect(exec).toHaveBeenCalledTimes(1);
    expect(result).toEqual(payment);
  });

  it('returns null when the payment does not exist', async () => {
    exec.mockResolvedValue(null);
    mockPaymentModel.findById.mockReturnValue({ exec });

    const result = await service.findById('missing-payment');

    expect(mockPaymentModel.findById).toHaveBeenCalledWith('missing-payment');
    expect(exec).toHaveBeenCalledTimes(1);
    expect(result).toBeNull();
  });

  describe('getPaymentForUser - historical payment access', () => {
    const paymentId = '507f1f77bcf86cd799439011';
    const bookingId = '507f1f77bcf86cd799439012';
    const userId = 'user-123';

    const payment = {
      id: paymentId,
      bookingType: BookingType.FLIGHT,
      bookingId,
      amountMinor: 15000,
      currency: 'USD',
      status: PaymentStatus.SUCCEEDED,
      bookingConfirmationStatus: BookingConfirmationStatus.CONFIRMED,
    };

    beforeEach(() => {
      mockPaymentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(payment),
      });
    });

    it.each(['Confirmed', 'Expired', 'Canceled'])(
      'allows the owner to retrieve a payment for a %s booking',
      async (status) => {
        mockBookingProvider.getBookingForUser.mockResolvedValue({
          bookingId,
          userId,
          status,
        });

        const result = await service.getPaymentForUser(paymentId, userId);

        expect(result).toMatchObject({
          paymentId,
          bookingId,
          status: PaymentStatus.SUCCEEDED,
        });

        expect(mockBookingProvider.getBookingForUser).toHaveBeenCalledWith(
          BookingType.FLIGHT,
          bookingId,
          userId,
        );

        expect(mockBookingProvider.getPayableBooking).not.toHaveBeenCalled();
      },
    );

    it('rejects access when the booking belongs to another user', async () => {
      mockBookingProvider.getBookingForUser.mockResolvedValue({
        bookingId,
        userId: 'another-user',
      });

      await expect(
        service.getPaymentForUser(paymentId, userId),
      ).rejects.toThrow(NotFoundException);
    });

    it('rejects access when the booking does not exist', async () => {
      mockBookingProvider.getBookingForUser.mockResolvedValue(null);

      await expect(
        service.getPaymentForUser(paymentId, userId),
      ).rejects.toThrow(NotFoundException);
    });

    it('rejects access when the payment does not exist', async () => {
      mockPaymentModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.getPaymentForUser(paymentId, userId),
      ).rejects.toThrow(NotFoundException);

      expect(mockBookingProvider.getBookingForUser).not.toHaveBeenCalled();
    });

    it('rejects an invalid payment ID', async () => {
      await expect(
        service.getPaymentForUser('invalid-payment-id', userId),
      ).rejects.toThrow(NotFoundException);

      expect(mockPaymentModel.findById).not.toHaveBeenCalled();
    });

    it('fails closed when the booking provider is unavailable', async () => {
      mockBookingProvider.getBookingForUser.mockRejectedValue(
        new ServiceUnavailableException(
          'Booking payment integration is not configured',
        ),
      );

      await expect(
        service.getPaymentForUser(paymentId, userId),
      ).rejects.toThrow(ServiceUnavailableException);
    });
  });

  describe('validateBookingForPayment', () => {
    const booking = {
      bookingId: 'booking-123',
      userId: 'user-123',
      status: 'Pending Payment',
      holdExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      policiesAcceptedAt: new Date(),
      amountMinor: 15000,
      currency: 'USD',
    };

    describe('retryPayment', () => {
      const paymentId = '507f1f77bcf86cd799439011';
      const bookingId = 'booking-retry-123';
      const userId = 'user-123';
      const paymentIntentId = 'pi_retry_123';

      const eligibleBooking = () => ({
        bookingId,
        userId,
        status: 'Pending Payment',
        holdExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
        policiesAcceptedAt: new Date(),
        amountMinor: 15000,
        currency: 'USD',
      });

      const existingPayment = () => ({
        id: paymentId,
        _id: new Types.ObjectId(paymentId),
        bookingType: BookingType.FLIGHT,
        bookingId,
        amountMinor: 15000,
        currency: 'USD',
        status: PaymentStatus.FAILED,
        stripePaymentIntentId: paymentIntentId,
      });

      const retryableIntent = () => ({
        id: paymentIntentId,
        amount: 15000,
        currency: 'usd',
        status: 'requires_payment_method',
        client_secret: 'pi_retry_client_secret',
        metadata: {
          paymentId,
          bookingType: BookingType.FLIGHT,
          bookingId,
        },
      });

      beforeEach(() => {
        mockPaymentModel.findById.mockReturnValue({
          exec: jest.fn().mockResolvedValue(existingPayment()),
        });

        mockBookingProvider.getPayableBooking.mockResolvedValue(
          eligibleBooking(),
        );

        mockStripeClient.client.paymentIntents.retrieve.mockResolvedValue(
          retryableIntent(),
        );
      });

      it('reuses an existing retryable Stripe PaymentIntent', async () => {
        const result = await service.retryPayment(paymentId, userId);

        expect(mockBookingProvider.getPayableBooking).toHaveBeenCalledWith(
          BookingType.FLIGHT,
          bookingId,
          userId,
        );

        expect(
          mockStripeClient.client.paymentIntents.retrieve,
        ).toHaveBeenCalledWith(paymentIntentId);

        expect(result).toEqual({
          paymentId,
          paymentIntentId,
          clientSecret: 'pi_retry_client_secret',
          status: 'requires_payment_method',
        });

        expect(
          mockStripeClient.client.paymentIntents.create,
        ).not.toHaveBeenCalled();
      });

      it('rejects a payment owned by another user', async () => {
        mockBookingProvider.getPayableBooking.mockResolvedValue({
          ...eligibleBooking(),
          userId: 'another-user',
        });

        await expect(service.retryPayment(paymentId, userId)).rejects.toThrow();

        expect(
          mockStripeClient.client.paymentIntents.retrieve,
        ).not.toHaveBeenCalled();
      });

      it('rejects retry after the booking hold expires', async () => {
        mockBookingProvider.getPayableBooking.mockResolvedValue({
          ...eligibleBooking(),
          holdExpiresAt: new Date(Date.now() - 60_000),
        });

        await expect(service.retryPayment(paymentId, userId)).rejects.toThrow();

        expect(
          mockStripeClient.client.paymentIntents.retrieve,
        ).not.toHaveBeenCalled();
      });

      it('rejects retry for an already successful payment', async () => {
        mockPaymentModel.findById.mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...existingPayment(),
            status: PaymentStatus.SUCCEEDED,
          }),
        });

        await expect(service.retryPayment(paymentId, userId)).rejects.toThrow(
          ConflictException,
        );

        expect(
          mockStripeClient.client.paymentIntents.retrieve,
        ).not.toHaveBeenCalled();
      });

      it('rejects a Stripe PaymentIntent that is not retryable', async () => {
        mockStripeClient.client.paymentIntents.retrieve.mockResolvedValue({
          ...retryableIntent(),
          status: 'processing',
        });

        await expect(service.retryPayment(paymentId, userId)).rejects.toThrow(
          ConflictException,
        );

        expect(
          mockStripeClient.client.paymentIntents.create,
        ).not.toHaveBeenCalled();
      });

      it('rejects a Stripe PaymentIntent with mismatched payment details', async () => {
        mockStripeClient.client.paymentIntents.retrieve.mockResolvedValue({
          ...retryableIntent(),
          amount: 99999,
        });

        await expect(service.retryPayment(paymentId, userId)).rejects.toThrow();

        expect(
          mockStripeClient.client.paymentIntents.create,
        ).not.toHaveBeenCalled();
      });

      it('rejects an invalid payment ID', async () => {
        await expect(
          service.retryPayment('invalid-payment-id', userId),
        ).rejects.toThrow(NotFoundException);

        expect(mockPaymentModel.findById).not.toHaveBeenCalled();
        expect(
          mockStripeClient.client.paymentIntents.retrieve,
        ).not.toHaveBeenCalled();
      });
    });

    it('accepts an eligible booking from the provider', async () => {
      mockBookingProvider.getPayableBooking.mockResolvedValue({
        ...booking,
      });

      await expect(
        service.validateBookingForPayment(
          BookingType.FLIGHT,
          'booking-123',
          'user-123',
        ),
      ).resolves.toBeUndefined();

      expect(mockBookingProvider.getPayableBooking).toHaveBeenCalledWith(
        BookingType.FLIGHT,
        'booking-123',
        'user-123',
      );
    });

    it('rejects a booking owned by another user', async () => {
      mockBookingProvider.getPayableBooking.mockResolvedValue({
        ...booking,
        userId: 'another-user',
      });

      await expect(
        service.validateBookingForPayment(
          BookingType.FLIGHT,
          'booking-123',
          'user-123',
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('rejects an expired booking hold', async () => {
      mockBookingProvider.getPayableBooking.mockResolvedValue({
        ...booking,
        holdExpiresAt: new Date(Date.now() - 1000),
      });

      await expect(
        service.validateBookingForPayment(
          BookingType.HOTEL,
          'booking-123',
          'user-123',
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('propagates unavailable booking integration errors', async () => {
      mockBookingProvider.getPayableBooking.mockRejectedValue(
        new ServiceUnavailableException(
          'Booking payment integration is not configured',
        ),
      );

      await expect(
        service.validateBookingForPayment(
          BookingType.FLIGHT,
          'booking-123',
          'user-123',
        ),
      ).rejects.toThrow(ServiceUnavailableException);
    });
  });

  describe('cancelPaymentForExpiredBooking', () => {
    const paymentId = '507f1f77bcf86cd799439011';
    const bookingId = '507f1f77bcf86cd799439012';
    const paymentObjectId = new Types.ObjectId(paymentId);

    const makePayment = () => ({
      id: paymentId,
      _id: paymentObjectId,
      bookingType: BookingType.FLIGHT,
      bookingId,
      amountMinor: 15000,
      currency: 'USD',
      stripePaymentIntentId: 'pi_expiration_test',
      status: PaymentStatus.PROCESSING,
      bookingConfirmationStatus: BookingConfirmationStatus.NOT_REQUIRED,
    });

    const makeIntent = (status: string) => ({
      id: 'pi_expiration_test',
      amount: 15000,
      currency: 'usd',
      status,
      metadata: {
        paymentId,
        bookingType: BookingType.FLIGHT,
        bookingId,
      },
    });

    beforeEach(() => {
      mockPaymentModel.findById.mockImplementation(() => ({
        exec: jest.fn().mockResolvedValue(makePayment()),
      }));

      // Return the dynamically generated token.
      mockPaymentModel.findOneAndUpdate.mockImplementation(
        (
          _filter: unknown,
          update: {
            $set: {
              webhookProcessingToken: string;
            };
          },
        ) => ({
          exec: jest.fn().mockResolvedValue({
            webhookProcessingToken: update.$set.webhookProcessingToken,
          }),
        }),
      );

      mockPaymentModel.updateOne.mockResolvedValue({
        matchedCount: 1,
        modifiedCount: 1,
      });

      mockBookingProvider.getBookingExpirationState.mockResolvedValue({
        bookingId,
        status: 'Expired',
        holdExpiresAt: new Date(Date.now() - 60_000),
      });

      mockStripeClient.client.paymentIntents.retrieve.mockResolvedValue(
        makeIntent('requires_payment_method'),
      );

      mockStripeClient.client.paymentIntents.cancel.mockResolvedValue(
        makeIntent('canceled'),
      );
    });

    it('cancels a payment for an expired booking', async () => {
      const result = await service.cancelPaymentForExpiredBooking(paymentId);

      expect(result).toBe('canceled');

      expect(
        mockBookingProvider.getBookingExpirationState,
      ).toHaveBeenCalledWith(BookingType.FLIGHT, bookingId);

      expect(
        mockStripeClient.client.paymentIntents.cancel,
      ).toHaveBeenCalledWith('pi_expiration_test');

      // One update persists cancellation; another releases the lock.
      expect(mockPaymentModel.updateOne).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: paymentObjectId,
          webhookProcessingToken: expect.any(String) as string,
        }),
        {
          $set: {
            status: PaymentStatus.CANCELED,
          },
        },
      );
    });

    it('does not cancel a confirmed booking payment', async () => {
      mockBookingProvider.getBookingExpirationState.mockResolvedValue({
        bookingId,
        status: 'Confirmed',
        holdExpiresAt: new Date(Date.now() - 60_000),
      });

      const result = await service.cancelPaymentForExpiredBooking(paymentId);

      expect(result).toBe('not_expired');

      expect(
        mockStripeClient.client.paymentIntents.cancel,
      ).not.toHaveBeenCalled();
    });

    it('does not cancel a booking whose hold is still valid', async () => {
      mockBookingProvider.getBookingExpirationState.mockResolvedValue({
        bookingId,
        status: 'Pending Payment',
        holdExpiresAt: new Date(Date.now() + 60_000),
      });

      const result = await service.cancelPaymentForExpiredBooking(paymentId);

      expect(result).toBe('not_expired');

      expect(
        mockStripeClient.client.paymentIntents.cancel,
      ).not.toHaveBeenCalled();
    });

    it('synchronizes an already canceled Stripe PaymentIntent', async () => {
      mockStripeClient.client.paymentIntents.retrieve.mockResolvedValue(
        makeIntent('canceled'),
      );

      const result = await service.cancelPaymentForExpiredBooking(paymentId);

      expect(result).toBe('already_canceled');

      expect(
        mockStripeClient.client.paymentIntents.cancel,
      ).not.toHaveBeenCalled();
    });

    it('does not cancel a successfully paid intent', async () => {
      mockStripeClient.client.paymentIntents.retrieve.mockResolvedValue(
        makeIntent('succeeded'),
      );

      const result = await service.cancelPaymentForExpiredBooking(paymentId);

      expect(result).toBe('reconciliation_required');

      expect(
        mockStripeClient.client.paymentIntents.cancel,
      ).not.toHaveBeenCalled();
    });

    it('does not cancel when another worker owns the payment lock', async () => {
      mockPaymentModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.cancelPaymentForExpiredBooking(paymentId),
      ).rejects.toThrow(ServiceUnavailableException);

      expect(
        mockStripeClient.client.paymentIntents.retrieve,
      ).not.toHaveBeenCalled();

      expect(
        mockStripeClient.client.paymentIntents.cancel,
      ).not.toHaveBeenCalled();
    });

    it('rejects mismatched Stripe payment details', async () => {
      mockStripeClient.client.paymentIntents.retrieve.mockResolvedValue({
        ...makeIntent('requires_payment_method'),
        amount: 99999,
      });

      await expect(
        service.cancelPaymentForExpiredBooking(paymentId),
      ).rejects.toThrow(ConflictException);

      expect(
        mockStripeClient.client.paymentIntents.cancel,
      ).not.toHaveBeenCalled();
    });

    it('does not persist cancellation when Stripe fails', async () => {
      mockStripeClient.client.paymentIntents.cancel.mockRejectedValue(
        new Error('Stripe cancellation temporarily unavailable'),
      );

      await expect(
        service.cancelPaymentForExpiredBooking(paymentId),
      ).rejects.toThrow('Stripe cancellation temporarily unavailable');

      const cancellationUpdates = mockPaymentModel.updateOne.mock.calls.filter(
        (call: unknown[]) => {
          const update = call[1] as {
            $set?: { status?: PaymentStatus };
          };

          return update?.$set?.status === PaymentStatus.CANCELED;
        },
      );

      expect(cancellationUpdates).toHaveLength(0);
    });

    it('recovers when Stripe canceled the intent but local persistence failed', async () => {
      // Simulate successful cancellation at Stripe.
      mockStripeClient.client.paymentIntents.cancel.mockResolvedValue(
        makeIntent('canceled'),
      );

      // The first cancellation persistence attempt fails,
      // while lock release succeeds.
      mockPaymentModel.updateOne
        .mockResolvedValueOnce({
          matchedCount: 0,
          modifiedCount: 0,
        })
        .mockResolvedValueOnce({
          matchedCount: 1,
          modifiedCount: 1,
        });

      await expect(
        service.cancelPaymentForExpiredBooking(paymentId),
      ).rejects.toThrow(ServiceUnavailableException);

      expect(
        mockStripeClient.client.paymentIntents.cancel,
      ).toHaveBeenCalledTimes(1);

      // On retry, Stripe confirms that the intent
      // was already canceled.
      mockStripeClient.client.paymentIntents.retrieve.mockResolvedValue(
        makeIntent('canceled'),
      );

      mockPaymentModel.updateOne.mockResolvedValue({
        matchedCount: 1,
        modifiedCount: 1,
      });

      const result = await service.cancelPaymentForExpiredBooking(paymentId);

      expect(result).toBe('already_canceled');

      // The retry must not attempt Stripe cancellation again.
      expect(
        mockStripeClient.client.paymentIntents.cancel,
      ).toHaveBeenCalledTimes(1);

      expect(mockPaymentModel.updateOne).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: paymentObjectId,
          webhookProcessingToken: expect.any(String) as string,
        }),
        {
          $set: {
            status: PaymentStatus.CANCELED,
          },
        },
      );
    });

    it('does not persist cancellation after losing its processing lease', async () => {
      // Stripe reports successful cancellation.
      mockStripeClient.client.paymentIntents.cancel.mockResolvedValue(
        makeIntent('canceled'),
      );

      // Simulate MongoDB rejecting the cancellation update
      // because the processing lease is no longer valid.
      mockPaymentModel.updateOne
        .mockResolvedValueOnce({
          matchedCount: 0,
          modifiedCount: 0,
        })
        .mockResolvedValueOnce({
          matchedCount: 0,
          modifiedCount: 0,
        });

      await expect(
        service.cancelPaymentForExpiredBooking(paymentId),
      ).rejects.toThrow(ServiceUnavailableException);

      const cancellationUpdate = (
        mockPaymentModel.updateOne.mock.calls as unknown[][]
      ).find((call: unknown[]) => {
        const update = call[1] as {
          $set?: { status?: PaymentStatus };
        };

        return update?.$set?.status === PaymentStatus.CANCELED;
      });

      expect(cancellationUpdate).toBeDefined();

      const filter = cancellationUpdate?.[0] as {
        webhookProcessingToken: string;
        webhookProcessingLeaseExpiresAt: {
          $gt: Date;
        };
      };

      expect(typeof filter.webhookProcessingToken).toBe('string');

      expect(filter.webhookProcessingLeaseExpiresAt.$gt).toBeInstanceOf(Date);

      expect(
        mockStripeClient.client.paymentIntents.cancel,
      ).toHaveBeenCalledTimes(1);
    });

    it('recovers when Stripe cancellation succeeds but its response is lost', async () => {
      mockStripeClient.client.paymentIntents.retrieve
        .mockResolvedValueOnce(makeIntent('requires_payment_method'))
        .mockResolvedValueOnce(makeIntent('canceled'));

      mockStripeClient.client.paymentIntents.cancel.mockRejectedValue(
        new Error('Stripe response lost'),
      );

      const result = await service.cancelPaymentForExpiredBooking(paymentId);

      expect(result).toBe('canceled');

      expect(
        mockStripeClient.client.paymentIntents.retrieve,
      ).toHaveBeenCalledTimes(2);

      expect(
        mockStripeClient.client.paymentIntents.cancel,
      ).toHaveBeenCalledTimes(1);

      expect(mockPaymentModel.updateOne).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: paymentObjectId,
          webhookProcessingToken: expect.any(String) as string,
        }),
        {
          $set: {
            status: PaymentStatus.CANCELED,
          },
        },
      );
    });
  });
});
