/**
 * Real Stripe test payments for seeded bookings.
 *
 * The traveller starts the payment through the backend (POST /api/payments),
 * exactly as the checkout page does. The PaymentIntent the backend created is
 * then confirmed in Stripe test mode with the test card pm_card_visa, and the
 * genuine `payment_intent.succeeded` event is fetched back from Stripe and
 * delivered to the backend's webhook, signed with STRIPE_WEBHOOK_SECRET. That
 * is the same event `stripe listen` would forward; if the CLI is running too,
 * the backend processes each event once by id (see deliverEvent).
 */
'use strict';
const Stripe = require('stripe');
const { sleep } = require('./context.cjs');

function createStripe(key) {
  const StripeCtor = Stripe.default ?? Stripe;
  return new StripeCtor(key);
}

async function findEvent(stripe, type, objectId, sinceSeconds) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const list = await stripe.events.list({ type, created: { gte: sinceSeconds }, limit: 100 });
    const match = list.data.find((event) => event.data.object.id === objectId);
    if (match) return match;
    await sleep(750);
  }
  throw new Error(`Stripe did not report ${type} for ${objectId}`);
}

async function deliverEvent(apiUrl, stripe, webhookSecret, event) {
  const payload = JSON.stringify(event);
  // When `stripe listen` is running too, it may deliver the same event at the
  // same moment. The backend then answers 503 ("being processed") so that the
  // sender retries, as Stripe does; once the first copy is done, a resend is
  // accepted as a duplicate.
  for (let attempt = 1; ; attempt++) {
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
    const response = await fetch(`${apiUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': signature },
      body: payload,
    });
    if (response.ok) return;
    const text = await response.text();
    if (response.status !== 503 || attempt >= 20) {
      throw new Error(`Webhook ${event.type} rejected: ${response.status} ${text}`);
    }
    await sleep(500);
  }
}

/**
 * Pays for a Pending Payment booking whose policies are accepted and waits
 * until the backend reports it Confirmed. Returns the PaymentIntent id.
 */
async function payBooking({ session, stripe, apiUrl, webhookSecret, bookingType, bookingId, readStatus }) {
  const since = Math.floor(Date.now() / 1000) - 60;
  const payment = await session.post('/api/payments', { bookingType, bookingId });
  const intent = await stripe.paymentIntents.confirm(payment.paymentIntentId, {
    payment_method: 'pm_card_visa',
    return_url: 'https://example.com/stripe-return',
  });
  if (intent.status !== 'succeeded') throw new Error(`PaymentIntent ${intent.id} is ${intent.status}`);
  const event = await findEvent(stripe, 'payment_intent.succeeded', intent.id, since);
  await deliverEvent(apiUrl, stripe, webhookSecret, event);
  for (let attempt = 0; attempt < 40; attempt++) {
    const status = await readStatus();
    if (status === 'Confirmed') return intent.id;
    await sleep(500);
  }
  throw new Error(`${bookingType} booking ${bookingId} was paid but is not Confirmed`);
}

/** Forwards the refund events Stripe produced for a PaymentIntent. */
async function deliverRefundEvents({ stripe, apiUrl, webhookSecret, paymentIntentId, sinceSeconds }) {
  const refunds = await stripe.refunds.list({ payment_intent: paymentIntentId, limit: 10 });
  for (const refund of refunds.data) {
    for (const type of ['refund.created', 'refund.updated']) {
      const list = await stripe.events.list({ type, created: { gte: sinceSeconds }, limit: 100 });
      for (const event of list.data.filter((e) => e.data.object.id === refund.id)) {
        await deliverEvent(apiUrl, stripe, webhookSecret, event);
      }
    }
  }
  return refunds.data;
}

module.exports = { createStripe, payBooking, deliverEvent, deliverRefundEvents, findEvent };
