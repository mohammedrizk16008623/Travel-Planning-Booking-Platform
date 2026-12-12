
# Booking–Payment Integration Contract

Related requirements: PAY-01, PAY-02, PAY-04, FLT-21, FLT-22,
HTL-16, HTL-18

Status: Proposed — pending integration validation.

## 1. Purpose

Define a consistent integration interface between flight
bookings, hotel reservations, and payment processing.

The contract ensures reliable payment initiation,
booking confirmation, hold expiration, and recovery
from failed or delayed payment operations.

## 2. Module Responsibilities

### Flight Bookings
- Manage flight reservations and seat inventory.
- Maintain booking status and hold expiration.
- Validate whether a flight booking can be confirmed.
- Confirm or expire bookings atomically.

### Hotel Bookings
- Manage hotel reservations and room availability.
- Maintain reservation status and hold expiration.
- Validate whether a hotel reservation can be confirmed.
- Confirm or expire reservations atomically.

### Payments
- Manage Stripe PaymentIntents in test mode.
- Validate payment eligibility.
- Maintain payment records and statuses.
- Verify and process Stripe webhook events.
- Coordinate payment outcomes with booking services.
- Handle retries, expiration, and reconciliation.

### Authentication
- Provide a verified authenticated user identity.
- Enforce protected access to payment endpoints.

## 3. Payment Creation

POST /api/payments

Authenticated request:

{
  "bookingType": "flight",
  "bookingId": "<booking-id>"
}

Supported booking types:
- flight
- hotel
- flight_change (FLT-27): the fare difference of a pending change to a dearer
  flight. `bookingId` is the flight booking's ID. The payment belongs to the
  change it was opened for; choosing another flight closes it first.

Calling this again while the payment is still open returns the same payment,
so a traveler who lost the page can carry on.

The backend must not trust client-supplied payment amounts,
currencies, booking ownership, or expiration timestamps.

## 4. Booking Payment Snapshot

Internal operation:

getPayableBooking(bookingType, bookingId, userId)

Example response:

{
  "bookingType": "flight",
  "bookingId": "<booking-id>",
  "userId": "<owner-id>",
  "status": "Pending Payment",
  "amountMinor": 15000,
  "currency": "EGP",
  "holdExpiresAt": "<ISO-8601 datetime>",
  "policiesAcceptedAt": "<ISO-8601 datetime>"
}

All values must originate from authoritative booking records.

Amounts use the currency's smallest unit according to
Stripe's currency rules.

### Platform currency (PAY-04)

Cabin fares, baggage fees, and hotel room rates are entered and quoted in
Egyptian pounds (EGP). Flight and hotel search and booking responses report
their price currency. Hotel reservation details and cancellation previews
report the booking's stored currency alongside their amounts.

New bookings and payment records use EGP. The backend rejects a first payment
for a historical booking in another currency with `409`. Existing payment
attempts and their refunds retain the original charge currency. Historical
reservations without a currency snapshot report `null` and remain ineligible
for payment.

### Policy acceptance (PAY-02)

- **Hotel checkout.** Display `policy.checkInTime`, `policy.checkOutTime`, and
  `policy.cancellationTiers` from `GET /api/hotels/:id`. When the traveler
  checks the acceptance box, send `acceptPolicies: true` and the exact
  `policy.updatedAt` string as `policyUpdatedAt` in `POST /api/hotel-bookings`.
  The hold response includes `policiesAcceptedAt` and `acceptedPolicyUpdatedAt`.
  A missing version with acceptance returns `400`. A changed version returns
  `409` so the traveler can review the current terms before booking again.
- **Flight checkout.** Display the `policies` for each segment returned by
  `POST /api/flight-bookings/hold`. When the traveler accepts those terms,
  submit `acceptPolicies: true` with that hold ID and passenger details to
  `POST /api/flight-bookings`. The hold stores the baggage and cancellation
  terms, and the booking response includes `policiesAcceptedAt`.

## 5. Payment Eligibility

Payment initiation requires:

- An authenticated user.
- A booking belonging to that user.
- A booking currently awaiting payment.
- A valid, unexpired booking hold.
- Accepted provider policies.
- A valid positive amount and EGP for new payments.

Payable booking details must remain consistent while
an active payment attempt is being processed.
Starting payment locks the submitted flight details and total for the
remainder of the hold. The webhook verifies the charged amount and currency
against those terms before confirming the flight reservation.

## 6. Payment Response

Example response:

{
  "paymentId": "<internal-payment-id>",
  "status": "<payment-status>",
  "clientSecret": "<Stripe-PaymentIntent-client-secret>"
}

The clientSecret is used by Stripe.js to complete payment.

It must not be unnecessarily persisted or written to logs.

## 7. Successful Payment Processing

1. Stripe sends a payment webhook.
2. The backend verifies the webhook signature.
3. Payment identity, amount, currency, and booking
   association are validated.
4. Payment state is updated idempotently.
5. The relevant booking service attempts confirmation.
6. Booking confirmation occurs only when all booking
   and inventory conditions remain valid.

Frontend-reported payment success is not sufficient
to confirm a booking.

## 8. Booking Integration Interface

Required conceptual operations:

getPayableBooking(type, id, userId)

confirmPaidBooking(type, id, paymentReference)

expireBookingHold(type, id)

These are internal service operations, not additional
public REST endpoints.

Booking confirmation and expiration operations must
prevent duplicate transitions and inconsistent inventory.

## 9. Failure, Retry, and Expiration

- Failed payments may be retried while the booking
  hold remains valid.
- Active or successful payments must not be duplicated.
- Expired holds must block new payment attempts.
- Outstanding PaymentIntents must be cancelled when
  their associated booking holds expire.
- The payment recovery worker checks for expired holds every minute by
  default. `PAYMENTS_RECOVERY_ENABLED=false` disables it for environments
  that run recovery separately. `PAYMENTS_RECOVERY_INTERVAL_MS` sets the
  interval, with a minimum of 60000 milliseconds.
- Late successful payments must not automatically
  confirm expired bookings.
- Invalid late successes must be reconciled safely,
  including refunds when appropriate.
- Duplicate and out-of-order webhook events must not
  cause inconsistent payment or booking states.
- Subscribe the Stripe test webhook to `refund.created`,
  `refund.updated`, and `refund.failed` in addition to the existing
  PaymentIntent events. Booking refund events update the stored outcome and
  send the traveller one notification per terminal outcome (GEN-01).
- An airline cancellation ends any remaining seat holds on that flight
  immediately. Their recorded deadline and Expired status are updated
  together (FLT-06, GEN-11).

## 10. Security Requirements

- Use Stripe in test mode.
- Never transmit card details through the backend.
- Keep Stripe secret credentials server-side.
- Verify webhook signatures using the raw request body.
- Validate booking ownership on the backend.
- Never trust prices provided directly by clients.
- Prevent duplicate payment creation and processing.
- Never expose secrets in logs or API responses.

## 11. Required Integration Tests

1. Valid flight booking initiates payment.
2. Valid hotel reservation initiates payment.
3. Unauthorized booking access is rejected.
4. Expired booking holds are rejected.
5. Payment without accepted policies is rejected.
6. Failed payment can be retried within its hold.
7. Repeated initiation does not duplicate charges.
8. Invalid webhook signatures are rejected.
9. Verified payment confirms an eligible booking.
10. Duplicate webhooks do not repeat confirmation.
11. Late payment cannot confirm an expired booking.
12. Failed confirmation triggers safe reconciliation.

## 12. Integration Decisions

The following details must be finalized during
implementation and verified through integration tests:

- Shared booking status conventions.
- Booking identification and reference format.
- Internal service method signatures.
- Hold expiration scheduling and recovery.
- Payment cancellation and refund coordination.
- Failure reconciliation and retry mechanisms.
- Database consistency and concurrency handling.

All finalized behavior must remain consistent with
the official project requirements.
