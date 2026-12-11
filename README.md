# Travel-Planning-Booking-Platform

GIU Software Project I — Travel Planning and Booking Platform

- `backend/`: NestJS + MongoDB REST API, documented with Swagger UI.
- `frontend/`: Next.js app.

## Requirements

- Node.js 20 or newer, with npm
- A MongoDB Atlas database (the team connection string)
- A Stripe account in test mode, plus the [Stripe CLI](https://docs.stripe.com/stripe-cli) for payment webhooks
- Optional: an SMTP account for email verification (ACC-02) and password recovery (ACC-07)
- Optional: an SMTP inbox for notification emails (GEN-01-B), e.g. a local Mailpit at `smtp://127.0.0.1:1025`; outside production every email goes to `SMTP_TEST_INBOX` (see `backend/README.md`)

## Backend setup

1. Install the dependencies:

   ```bash
   cd backend
   npm install
   ```

2. Create `backend/.env` from the template at the repository root and fill it in:

   ```bash
   cp ../.env.example .env
   ```

   `MONGODB_URI`, `JWT_SECRET` and `STRIPE_SECRET_KEY` (a `sk_test_` key) are required. Every variable is explained in [.env.example](.env.example). `backend/.env` is git-ignored, so never commit it.

3. Seed the database. Run these from `backend/`; running them again changes nothing:

   ```bash
   # The admin account from ADMIN_NAME / ADMIN_EMAIL / ADMIN_PASSWORD (ACC-18)
   npm run seed:admin

   # The official countries, cities and airports reference data
   node scripts/seed-reference-data.cjs
   # Check it without writing:
   node scripts/seed-reference-data.cjs --verify

   # Indexes that keep one active payment per booking
   node scripts/init-payment-indexes.cjs
   ```

4. Start the API:

   ```bash
   npm run start:dev
   ```

   The API listens on <http://localhost:3000>, or on `PORT` if you set it.

## Swagger UI

Open **<http://localhost:3000/api/docs>**. Every endpoint is listed there, grouped by feature, and the requirement IDs (ACC-xx, FLT-xx, HTL-xx, ITN-xx, PAY-xx, GEN-xx) appear in the summaries.

Logging in in Swagger UI:

1. Register with `POST /api/auth/register`, or use the seeded admin.
2. Call `POST /api/auth/login`. The API sets an httpOnly `access_token` cookie, and the browser sends it with every request "Try it out" makes from the same page. You don't need to paste a token.
3. To act as someone else, call `POST /api/auth/logout`, then log in with the other account. Moderator accounts are created by the admin with `POST /api/admin/moderators` (ACC-13).

The cookies are `secure`. Browsers accept them on `http://localhost` but not on a plain-HTTP LAN address.

## Payments (Stripe test mode)

Forward Stripe webhooks to the local API. Keep this running in a second terminal:

```bash
stripe login
stripe listen --forward-to localhost:3000/api/payments/webhook
```

`stripe listen` prints a webhook signing secret (`whsec_...`). Put it in `STRIPE_WEBHOOK_SECRET` in `backend/.env`, then restart the API.

The booking and payment flow in Swagger UI:

1. Hold a booking: `POST /api/hotel-bookings`, or `POST /api/flight-bookings/hold` followed by `POST /api/flight-bookings`.
2. Read the provider policies with `GET /api/bookings/{type}/{id}/policies`, then accept them with `POST /api/bookings/{type}/{id}/accept-policies` (PAY-02).
3. Start the payment with `POST /api/payments`. It returns a Stripe PaymentIntent.
4. Without the frontend, confirm the PaymentIntent with a test card from the Stripe CLI:

   ```bash
   stripe payment_intents confirm pi_... --payment-method pm_card_visa
   ```

   The webhook then confirms the booking.

## Tests

From `backend/`:

```bash
npm test
```

The tests run against an in-memory MongoDB and need no `.env`.

## Frontend

```bash
cd frontend
npm install
npm run dev -- -p 3001
```

Port 3001 keeps it clear of the API on port 3000.

Card payments need Stripe's publishable key on the frontend. Create `frontend/.env.local` (git-ignored) with:

```bash
# The pk_test_ key from the same Stripe account and mode as STRIPE_SECRET_KEY
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=
# Optional: where the frontend server reaches the API (default http://localhost:3000)
BACKEND_URL=http://localhost:3000
```

Restart `npm run dev` after changing it. Without the key the card form is not shown and the booking pages say so.
