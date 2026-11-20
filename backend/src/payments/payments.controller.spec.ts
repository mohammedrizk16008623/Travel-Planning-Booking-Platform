import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { StripeClient } from './stripe.config';

describe('PaymentsController webhook verification', () => {
  const webhookSecret = 'whsec_unit_test_only';
  const stripe = new Stripe('sk_test_unit_test_only');

  const mockStripeClient = {
    client: stripe,
  } as StripeClient;

  const mockConfigService = {
    get: jest.fn().mockReturnValue(webhookSecret),
  } as unknown as ConfigService;

  const mockPaymentsService = {
    processStripeWebhook: jest.fn(),
  };

  const controller = new PaymentsController(
    mockStripeClient,
    mockConfigService,
    mockPaymentsService as unknown as PaymentsService,
  );

  const payload = JSON.stringify({
    id: 'evt_test_123',
    object: 'event',
    type: 'payment_intent.succeeded',
    data: {
      object: {
        id: 'pi_test_123',
        object: 'payment_intent',
      },
    },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockPaymentsService.processStripeWebhook.mockResolvedValue({
      received: true,
      processed: false,
    });
  });

  it('verifies a valid signature and forwards the event to the service', async () => {
    const signature = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: webhookSecret,
    });

    const result = await controller.handleWebhook(
      { rawBody: Buffer.from(payload) } as Parameters<
        typeof controller.handleWebhook
      >[0],
      signature,
    );

    expect(result).toEqual({
      received: true,
      processed: false,
    });

    expect(mockPaymentsService.processStripeWebhook).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'evt_test_123',
        type: 'payment_intent.succeeded',
      }),
    );
  });

  it('rejects an invalid signature', async () => {
    await expect(
      controller.handleWebhook(
        { rawBody: Buffer.from(payload) } as Parameters<
          typeof controller.handleWebhook
        >[0],
        'invalid-signature',
      ),
    ).rejects.toThrow(BadRequestException);

    expect(mockPaymentsService.processStripeWebhook).not.toHaveBeenCalled();
  });

  it('rejects a signed event from Stripe live mode', async () => {
    const event = JSON.parse(payload) as Record<string, unknown>;
    const livePayload = JSON.stringify({ ...event, livemode: true });
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: livePayload,
      secret: webhookSecret,
    });
    await expect(
      controller.handleWebhook(
        { rawBody: Buffer.from(livePayload) } as Parameters<
          typeof controller.handleWebhook
        >[0],
        signature,
      ),
    ).rejects.toThrow('Only Stripe test-mode events are accepted');
    expect(mockPaymentsService.processStripeWebhook).not.toHaveBeenCalled();
  });

  it('rejects missing raw request bodies', async () => {
    await expect(
      controller.handleWebhook(
        {} as Parameters<typeof controller.handleWebhook>[0],
        'any-signature',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects a missing signature', async () => {
    await expect(
      controller.handleWebhook(
        { rawBody: Buffer.from(payload) } as Parameters<
          typeof controller.handleWebhook
        >[0],
        undefined,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('propagates payment-processing failures', async () => {
    const signature = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: webhookSecret,
    });

    mockPaymentsService.processStripeWebhook.mockRejectedValue(
      new Error('Payment processing failed'),
    );

    await expect(
      controller.handleWebhook(
        { rawBody: Buffer.from(payload) } as Parameters<
          typeof controller.handleWebhook
        >[0],
        signature,
      ),
    ).rejects.toThrow('Payment processing failed');
  });
});
