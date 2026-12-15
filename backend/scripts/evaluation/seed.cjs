#!/usr/bin/env node
/**
 * SP1 final evaluation: seeds every row of the Seed List.
 *
 *   node scripts/evaluation/seed.cjs --date 2026-12-20
 *
 * D (--date) is the evaluation date; every "D+N" in the Seed List is a Cairo
 * calendar date counted from it. Items the Seed List puts in the past (the
 * departed flight, completed stays, expired holds) are placed before TODAY,
 * so they are in the past both now and on D.
 *
 * Needs: the backend running against the evaluation database (same
 * backend/.env), with Stripe test keys. The database should hold nothing
 * but the evaluation data: use reset.cjs to start from a clean database.
 *
 * What it writes directly to the database (no API exists for these): the
 * official reference rows, the admin and traveller accounts, and the
 * "time travel" that moves already-booked items into the past. Everything
 * else (providers, moderators, flights, rooms, bookings, Stripe payments,
 * cancellations, reviews, itineraries, posts, reports) goes through the
 * backend's HTTP API, so it obeys the same rules as the app.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const bcrypt = require('bcrypt');
const ctx = require('./lib/context.cjs');
const { Session } = require('./lib/api.cjs');
const { createStripe, payBooking, deliverRefundEvents } = require('./lib/stripe-pay.cjs');
const plan = require('./lib/plan.cjs');

const { step, log, sleep } = ctx;

// ---------------------------------------------------------------------------
// Run state: everything created, by Seed ID.
// ---------------------------------------------------------------------------
const S = {
  users: {}, // id -> { _id, email, password, ... }
  sessions: {}, // id -> Session
  airlines: {}, hotels: {}, rooms: {}, flights: {},
  flightBookings: {}, hotelBookings: {}, itineraries: {}, posts: {}, comments: {}, reviews: {}, reports: {},
  notes: [], // facts the evaluator needs (printed and saved)
};

let env; let db; let stripe; let dates; let today;

async function main() {
  const a = ctx.args();
  env = ctx.loadEnv();
  dates = ctx.evaluationDate(a.date);
  today = ctx.evaluationDate(new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10)); // Cairo "today"
  if (dates.D < today.D) throw new Error(`The evaluation date ${dates.D} is in the past`);
  stripe = createStripe(env.stripeKey);
  db = await ctx.connect(env.mongoUri);
  try {
    await preflight(a);
    await seedReference();
    await seedAccounts();
    await seedProviders();
    await seedModerators();
    await configureAirlines();
    await seedFlights();
    await configureHotels();
    await seedRooms();
    await seedFlightBookings();
    await seedHotelBookings();
    await seedPastAndExpired();
    await seedReviews();
    await seedItineraries();
    await seedBlog();
    await seedModeration();
    await seedNotifications();
    await finalChecks();
    await writeOutputs();
    log(`\nDone. Seeded for D = ${dates.D}.`);
  } finally {
    await ctx.mongoose.disconnect();
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const oid = (value) => new ctx.mongoose.Types.ObjectId(String(value));
const media = (name) => path.join(ctx.MEDIA_DIR, name);
const user = (id) => S.users[id];
const as = (id) => S.sessions[id];

async function login(id) {
  const u = user(id);
  S.sessions[id] = await Session.login(env.apiUrl, u.email, u.password);
  return S.sessions[id];
}

function note(text) { S.notes.push(text); log(`   note: ${text}`); }

async function preflight(a) {
  step('Preflight');
  const health = await fetch(env.apiUrl).then((r) => r.text()).catch(() => null);
  if (health === null) throw new Error(`The backend is not reachable at ${env.apiUrl}. Start it first.`);
  if (process.env.PAYMENTS_RECOVERY_ENABLED === 'false') {
    throw new Error('PAYMENTS_RECOVERY_ENABLED=false: the expired holds (FB7, HB3) need the backend\'s payment recovery to cancel their PaymentIntents');
  }
  const existing = await db.collection('users').countDocuments({ email: new RegExp(`@${plan.DOMAIN.replace('.', '\\.')}$`) });
  if (existing && !a.force) {
    throw new Error('Evaluation accounts already exist. Run reset.cjs (clean database, then this seed).');
  }
  log(`   backend ${env.apiUrl}, database "${db.databaseName}", D = ${dates.D}, today = ${today.D}`);
}

async function seedReference() {
  step('REF: official reference datasets');
  execFileSync(process.execPath, [path.join(ctx.BACKEND_DIR, 'scripts', 'seed-reference-data.cjs')], { stdio: 'inherit', cwd: ctx.BACKEND_DIR });
}

// ---------------------------------------------------------------------------
// A1, U1-U7, extra travellers
// ---------------------------------------------------------------------------
function accountDocument({ name, email, role, passwordHash }) {
  const now = new Date();
  return {
    name, email, passwordHash, role, status: 'active', termsAccepted: true, privacyAccepted: true,
    emailVerificationPending: false, emailVerifiedAt: now, failedLoginAttempts: 0, lockUntil: null,
    mustChangePassword: false, refreshTokenHash: null, lastSessionActivity: null, activeSessionId: null,
    phone: null, preferredCurrency: 'EGP', createdAt: now, updatedAt: now, __v: 0,
  };
}

async function seedAccounts() {
  step('A1, U1-U7: accounts');
  const users = db.collection('users');
  // A1: the admin from backend/.env (same as `npm run seed:admin`).
  const admin = {
    id: 'A1', role: 'admin', name: process.env.ADMIN_NAME || 'Platform Admin',
    email: (process.env.ADMIN_EMAIL || `admin@${plan.DOMAIN}`).toLowerCase(),
    password: process.env.ADMIN_PASSWORD || 'Contrail-A1-2026',
  };
  const existingAdmin = await users.findOne({ email: admin.email });
  if (existingAdmin) {
    if (existingAdmin.role !== 'admin') throw new Error(`${admin.email} exists but is not an admin`);
    await users.updateOne({ _id: existingAdmin._id }, { $set: {
      passwordHash: await bcrypt.hash(admin.password, 10), status: 'active', failedLoginAttempts: 0, lockUntil: null, mustChangePassword: false,
    } });
    admin._id = existingAdmin._id;
  } else {
    admin._id = (await users.insertOne(accountDocument({ ...admin, passwordHash: await bcrypt.hash(admin.password, 10) }))).insertedId;
  }
  S.users.A1 = admin;
  for (const t of plan.TRAVELERS) {
    const doc = accountDocument({ ...t, passwordHash: await bcrypt.hash(t.password, 10) });
    S.users[t.id] = { ...t, _id: (await users.insertOne(doc)).insertedId };
  }
  await login('A1');
  log(`   ${Object.keys(S.users).length} accounts (admin ${admin.email})`);
}

// ---------------------------------------------------------------------------
// Providers and moderators (through the admin API)
// ---------------------------------------------------------------------------
async function seedProviders() {
  step('AL1, AL2, AL4, H1, H2, H4: providers created by the admin');
  for (const [id, a] of Object.entries(plan.AIRLINES)) {
    const created = await as('A1').post('/api/airlines', { name: a.name, code: a.code });
    S.airlines[id] = { ...a, _id: created._id ?? created.id };
  }
  for (const [id, h] of Object.entries(plan.HOTELS)) {
    const created = await as('A1').post('/api/hotels', {
      name: h.name, address: h.address, cityId: h.cityId, countryCode: h.countryCode,
      description: h.description, starClass: h.starClass, amenities: h.amenities,
    });
    S.hotels[id] = { ...h, _id: created._id ?? created.id };
  }
  log(`   airlines ${Object.keys(S.airlines).join(', ')}; hotels ${Object.keys(S.hotels).join(', ')}`);
}

async function seedModerators() {
  step('M1-M5: moderators created by the admin, temporary password changed');
  for (const m of plan.MODERATORS) {
    const provider = S.airlines[m.provider] ?? S.hotels[m.provider];
    const created = await as('A1').post('/api/admin/moderators', {
      name: m.name, email: m.email, role: m.role, providerId: String(provider._id), temporaryPassword: m.temporaryPassword,
    });
    const anon = new Session(env.apiUrl, m.email);
    await anon.post('/api/auth/change-temporary-password', { email: m.email, temporaryPassword: m.temporaryPassword, newPassword: m.password });
    S.users[m.id] = { ...m, _id: created.id ?? created._id };
    await login(m.id);
  }
  log(`   ${plan.MODERATORS.map((m) => `${m.id}->${m.provider}`).join(', ')}`);
}


// ---------------------------------------------------------------------------
// AL1 profile and policies; flights F1-F11
// ---------------------------------------------------------------------------
const moderatorOf = (providerId) => plan.MODERATORS.find((m) => m.provider === providerId)?.id;

async function configureAirlines() {
  step('AL1: logo, extra bag 200 (max 2), tiers 7d=100% 3d=50% 1d=20%');
  for (const [id, a] of Object.entries(S.airlines)) {
    const mod = as(moderatorOf(id));
    if (a.logo) await mod.upload(`/api/airlines/${a._id}`, 'logo', media(a.logo), 'PATCH');
    await mod.put(`/api/airlines/${a._id}/baggage-policy`, { extraBagPrice: 200, maxExtraBagsPerPassenger: 2 });
    await mod.put(`/api/airlines/${a._id}/cancellation-policy`, {
      tiers: plan.TIERS.map((t) => ({ daysBeforeDeparture: t.days, refundPercentage: t.percent })),
    });
  }
}

/** Local "YYYY-MM-DDTHH:mm" for a Seed List day offset. */
const localDateTime = (base, dayOffset, time) => `${base.day(dayOffset)}T${time}`;

async function createFlight(id, f, base = dates) {
  const mod = as(moderatorOf(f.airline));
  const created = await mod.post('/api/flights', {
    flightNumber: f.number, departureAirport: f.from, arrivalAirport: f.to,
    departureLocalDateTime: localDateTime(base, f.day, f.dep), arrivalLocalDateTime: localDateTime(base, f.arrDay, f.arr),
  });
  const flightId = created._id ?? created.id;
  for (const cabin of f.cabins) await mod.post(`/api/flights/${flightId}/cabins`, cabin);
  S.flights[id] = { ...f, _id: flightId };
  return S.flights[id];
}

async function seedFlights() {
  step('F1-F11 and F4-ALT (BON-CHG): flights (local times at each airport)');
  for (const [id, f] of Object.entries(plan.FLIGHTS)) await createFlight(id, f);
  const f7 = await db.collection('flights').findOne({ _id: oid(S.flights.F7._id) });
  note(`F7 ${plan.FLIGHTS.F7.number} LHR -> JFK: departs ${dates.day(10)} 11:00 Europe/London = ${f7.departureTimeUtc.toISOString()} UTC; arrives ${dates.day(10)} 14:05 America/New_York = ${f7.arrivalTimeUtc.toISOString()} UTC`);
  note(`EMPTY search: ${plan.EMPTY_SEARCH.from} -> ${plan.EMPTY_SEARCH.to} on ${dates.day(plan.EMPTY_SEARCH.day)} has no flights`);
  log(`   ${Object.keys(S.flights).length} flights`);
}

// ---------------------------------------------------------------------------
// Hotels: photos, policies; rooms with availability
// ---------------------------------------------------------------------------
async function configureHotels() {
  step('H1: 3 photos, check-in 14:00, check-out 12:00, tiers; H2, H4 policies (H4 has no moderator)');
  for (const [id, h] of Object.entries(S.hotels)) {
    if (!moderatorOf(id)) {
      // H4: no moderator, so its policy is written directly.
      await db.collection('hotels').updateOne({ _id: oid(h._id) }, { $set: {
        'policy.checkInTime': h.checkIn, 'policy.checkOutTime': h.checkOut, 'policy.updatedAt': new Date(),
        'policy.cancellationTiers': h.tiers.map((t) => ({ daysBeforeCheckIn: t.days, refundPercentage: t.percent })),
      } });
      continue;
    }
    const mod = as(moderatorOf(id));
    for (const photo of h.photos) await mod.upload(`/api/hotels/${h._id}/photos`, 'image', media(photo));
    await mod.put(`/api/hotels/${h._id}/policies`, {
      checkInTime: h.checkIn, checkOutTime: h.checkOut,
      cancellationTiers: h.tiers.map((t) => ({ daysBeforeCheckIn: t.days, refundPercentage: t.percent })),
    });
  }
}

async function seedRooms() {
  step('R1-R8 (H1), H2 rooms, H4 rooms: bookable D+1 to D+30; R5 blocked D+5 to D+8');
  for (const [id, r] of Object.entries(plan.ROOMS)) {
    const hotel = S.hotels[r.hotel];
    if (!moderatorOf(r.hotel)) {
      // H4: no moderator to add rooms through the API.
      const now = new Date();
      const roomId = (await db.collection('rooms').insertOne({
        hotelId: oid(hotel._id), roomNumber: r.number, type: r.type, beds: r.beds, maxOccupancy: r.occupancy,
        pricePerNight: r.price, isActive: true, hasBeenReserved: false, createdAt: now, updatedAt: now, __v: 0,
      })).insertedId;
      await db.collection('roomavailabilities').insertOne({
        hotelId: oid(hotel._id), roomId, type: 'BOOKABLE', startDate: new Date(`${dates.day(1)}T00:00:00Z`),
        endDate: new Date(`${dates.day(30)}T00:00:00Z`), createdAt: now, updatedAt: now, __v: 0,
      });
      S.rooms[id] = { ...r, _id: roomId };
      continue;
    }
    const mod = as(moderatorOf(r.hotel));
    const created = await mod.post(`/api/hotels/${hotel._id}/rooms`, {
      roomNumber: r.number, type: r.type, beds: r.beds, maxOccupancy: r.occupancy, pricePerNight: r.price,
    });
    const roomId = created._id ?? created.id;
    await mod.post(`/api/hotels/${hotel._id}/rooms/${roomId}/availability`, { startDate: dates.day(1), endDate: dates.day(30) });
    if (r.blocked) {
      await mod.patch(`/api/hotels/${hotel._id}/rooms/${roomId}/availability`, {
        type: 'BLOCKED', startDate: dates.day(r.blocked[0]), endDate: dates.day(r.blocked[1]), reason: 'Maintenance (R5)',
      });
    }
    S.rooms[id] = { ...r, _id: roomId };
  }
  log(`   ${Object.keys(S.rooms).length} rooms`);
}


// ---------------------------------------------------------------------------
// Bookings: holds, details, policies, real Stripe test payments
// ---------------------------------------------------------------------------
const PASSENGER_DOB = { U1: '1994-03-12', U2: '1990-07-25', U6: '1988-11-02', default: '1992-05-18' };

function adultPassenger(id) {
  const [firstName, ...rest] = user(id).name.split(' ');
  return {
    type: 'adult', firstName, lastName: rest.join(' '), dateOfBirth: PASSENGER_DOB[id] ?? PASSENGER_DOB.default,
    nationality: 'EG', passportNumber: `A${String(user(id)._id).slice(-8).toUpperCase()}`,
    passportExpiry: dates.day(3 * 365), extraBags: 0,
  };
}

/** Hold + passenger details (+ policies accepted). Returns the booking id. */
async function holdFlight(travelerId, flightKey, cabinClass = 'Economy') {
  const session = as(travelerId);
  const hold = await session.post('/api/flight-bookings/hold', {
    segments: [{ flightId: String(S.flights[flightKey]._id), cabinClass }],
    passengers: { adults: 1, children: 0, infants: 0 },
  });
  const bookingId = hold.id ?? hold._id ?? hold.bookingId;
  await session.post('/api/flight-bookings', { bookingId, passengers: [adultPassenger(travelerId)], acceptPolicies: true });
  return bookingId;
}

async function payFlight(travelerId, bookingId) {
  const session = as(travelerId);
  return payBooking({
    session, stripe, apiUrl: env.apiUrl, webhookSecret: env.webhookSecret, bookingType: 'flight', bookingId,
    readStatus: async () => (await session.get(`/api/flight-bookings/${bookingId}`)).status,
  });
}

async function bookFlight(seedId, travelerId, flightKey, cabinClass) {
  const bookingId = await holdFlight(travelerId, flightKey, cabinClass);
  const paymentIntentId = await payFlight(travelerId, bookingId);
  const booking = await as(travelerId).get(`/api/flight-bookings/${bookingId}`);
  const total = booking.price?.totalPrice ?? booking.totalPrice;
  S.flightBookings[seedId] = { _id: bookingId, owner: travelerId, flight: flightKey, paymentIntentId, total, reference: booking.bookingReference };
  log(`   ${seedId}: ${travelerId} on ${flightKey} ${cabinClass ?? 'Economy'}, ${total} EGP, ${booking.status}, ${paymentIntentId}`);
  return S.flightBookings[seedId];
}

async function hotelPolicyVersion(hotelKey) {
  const hotel = await as('A1').get(`/api/hotels/${S.hotels[hotelKey]._id}`);
  return new Date(hotel.policy.updatedAt).toISOString();
}

async function holdHotel(travelerId, roomKey, checkIn, checkOut, adults = 2) {
  const room = S.rooms[roomKey];
  const hotelKey = room.hotel;
  const booking = await as(travelerId).post('/api/hotel-bookings', {
    hotelId: String(S.hotels[hotelKey]._id), checkIn, checkOut,
    rooms: [{ roomId: String(room._id), adults, childrenAges: [] }],
    acceptPolicies: true, policyUpdatedAt: await hotelPolicyVersion(hotelKey),
  });
  return booking.id ?? booking._id;
}

async function payHotel(travelerId, bookingId) {
  const session = as(travelerId);
  return payBooking({
    session, stripe, apiUrl: env.apiUrl, webhookSecret: env.webhookSecret, bookingType: 'hotel', bookingId,
    readStatus: async () => (await session.get(`/api/hotel-bookings/${bookingId}`)).status,
  });
}

async function bookHotel(seedId, travelerId, roomKey, checkIn, checkOut, adults) {
  const bookingId = await holdHotel(travelerId, roomKey, checkIn, checkOut, adults);
  const paymentIntentId = await payHotel(travelerId, bookingId);
  const booking = await as(travelerId).get(`/api/hotel-bookings/${bookingId}`);
  S.hotelBookings[seedId] = { _id: bookingId, owner: travelerId, room: roomKey, checkIn, checkOut, paymentIntentId, total: booking.totalPrice ?? booking.price?.totalPrice, reference: booking.bookingReference };
  log(`   ${seedId}: ${travelerId} room ${S.rooms[roomKey].number} ${checkIn} -> ${checkOut}, ${S.hotelBookings[seedId].total} EGP, ${booking.status}, ${paymentIntentId}`);
  return S.hotelBookings[seedId];
}

async function seedFlightBookings() {
  step('FB1, FB3, FB4, FB5, FB2, FB6: flight bookings paid with Stripe test payments');
  for (const t of plan.TRAVELERS) await login(t.id);
  await bookFlight('FB1', 'U1', 'F4');
  await bookFlight('FB3', 'U2', 'F4');
  await bookFlight('FB4', 'U6', 'F9');
  await bookFlight('FB5', 'U2', 'F5');
  // FB2: U1 cancels a paid booking, so the history has a cancellation and
  // Stripe shows an earlier refund (STR).
  const fb2 = await bookFlight('FB2', 'U1', 'F1');
  const since = Math.floor(Date.now() / 1000) - 60;
  const cancelled = await as('U1').post(`/api/flight-bookings/${fb2._id}/cancel`, {});
  await deliverRefundEvents({ stripe, apiUrl: env.apiUrl, webhookSecret: env.webhookSecret, paymentIntentId: fb2.paymentIntentId, sinceSeconds: since });
  const c = cancelled.cancellation ?? cancelled;
  log(`   FB2 cancelled: ${JSON.stringify(c).slice(0, 200)}`);
  // FB6: booked while F6 is in the future; moved into the past later.
  await bookFlight('FB6', 'U1', 'F6');
  if (S.flightBookings.FB3.total !== 1000) throw new Error(`FB3 must total 1,000 EGP, got ${S.flightBookings.FB3.total}`);
}

async function seedHotelBookings() {
  step('HB2, HB4, HB5, HB6: hotel reservations paid with Stripe test payments');
  await bookHotel('HB2', 'U1', 'R1', dates.day(20), dates.day(22));
  await bookHotel('HB4', 'U2', 'R8', dates.day(5), dates.day(6));
  await bookHotel('HB5', 'U2', 'R4', dates.day(6), dates.day(7));
  const hb6 = await bookHotel('HB6', 'U1', 'R2', dates.day(25), dates.day(26));
  const since = Math.floor(Date.now() / 1000) - 60;
  const cancelled = await as('U1').post(`/api/hotel-bookings/${hb6._id}/cancel`, {});
  await deliverRefundEvents({ stripe, apiUrl: env.apiUrl, webhookSecret: env.webhookSecret, paymentIntentId: hb6.paymentIntentId, sinceSeconds: since });
  log(`   HB6 cancelled: ${JSON.stringify(cancelled).slice(0, 300)}`);
  if (S.hotelBookings.HB4.total !== 900) throw new Error(`HB4 must total 900 EGP, got ${S.hotelBookings.HB4.total}`);
}


// ---------------------------------------------------------------------------
// Past and expired items. No API books the past, so these are booked (and
// paid) for future dates first and then moved back in time in the database.
// ---------------------------------------------------------------------------
const DAY_MS = 86400000;
// RV1: 11 reviews "from Completed stays (different users/dates)", one by
// U5. Only the Seed List's travellers are used, so some review twice, on
// different stays and dates. U1 is left out (HB1 must stay unreviewed).
// Reviews stay visible when their author is suspended, and show "Deleted
// user" after a deactivation, so the count does not drop during the session.
const RV1_REVIEWERS = ['U5', 'U2', 'U3', 'U4', 'U6', 'U7', 'U2', 'U3', 'U4', 'U6', 'U7'];
const RV1_RATINGS = [4, 5, 5, 3, 4, 5, 2, 4, 5, 3, 4];
const rv1Key = (i) => `RV1-${i + 1}`;

/** Moves a hotel booking so that it checks in on `checkIn` (a Date at UTC midnight). */
async function moveHotelBooking(bookingId, checkInDay) {
  const booking = await db.collection('hotelbookings').findOne({ _id: oid(bookingId) });
  const shift = booking.checkInDate.getTime() - new Date(`${checkInDay}T00:00:00Z`).getTime();
  const back = (d) => new Date(d.getTime() - shift);
  await db.collection('hotelbookings').updateOne({ _id: booking._id }, { $set: {
    checkInDate: back(booking.checkInDate), checkOutDate: back(booking.checkOutDate),
    createdAt: back(booking.createdAt), confirmedAt: booking.confirmedAt ? back(booking.confirmedAt) : undefined, updatedAt: new Date(),
  } });
}

async function expireHold(collection, bookingId, minutesAgo = 25) {
  const past = new Date(Date.now() - minutesAgo * 60000);
  await db.collection(collection).updateOne({ _id: oid(bookingId) }, { $set: {
    holdExpiresAt: new Date(past.getTime() + 10 * 60000), createdAt: past,
  } });
  await db.collection('payments').updateMany({ bookingId: String(bookingId) }, { $set: { holdExpiresAt: new Date(past.getTime() + 10 * 60000) } });
}

async function waitFor(label, check, seconds = 150) {
  for (let i = 0; i < seconds; i += 3) {
    if (await check()) return;
    await sleep(3000);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function seedPastAndExpired() {
  step('F6/FB6 departed, FB7 and HB3 expired, HB1 and RV1 completed stays');

  // F6 + FB6: depart 10 days before today; F6 becomes Departed.
  const f6 = await db.collection('flights').findOne({ _id: oid(S.flights.F6._id) });
  const target = ctx.zonedToUtc(today.day(-plan.FLIGHTS.F6.pastDaysAgo), plan.FLIGHTS.F6.dep, 'Africa/Cairo');
  const shift = f6.departureTimeUtc.getTime() - target.getTime();
  const back = (d) => new Date(d.getTime() - shift);
  await db.collection('flights').updateOne({ _id: f6._id }, { $set: {
    departureTimeUtc: back(f6.departureTimeUtc), arrivalTimeUtc: back(f6.arrivalTimeUtc),
    departureLocalDate: today.day(-plan.FLIGHTS.F6.pastDaysAgo), status: 'Departed',
  } });
  const fb6 = await db.collection('flightbookings').findOne({ _id: oid(S.flightBookings.FB6._id) });
  await db.collection('flightbookings').updateOne({ _id: fb6._id }, { $set: {
    departureTime: back(fb6.departureTime), arrivalTime: back(fb6.arrivalTime),
    'segments.0.departureTime': back(fb6.segments[0].departureTime), 'segments.0.arrivalTime': back(fb6.segments[0].arrivalTime),
    createdAt: back(fb6.createdAt), confirmedAt: back(fb6.confirmedAt),
  } });
  log(`   F6 departed ${today.day(-plan.FLIGHTS.F6.pastDaysAgo)}; FB6 is U1's past booking`);

  // FB7: U2's hold on F1 with a started (unpaid) payment, expired by the
  // backend's own sweep, which releases the seat and cancels the PaymentIntent.
  const fb7 = await holdFlight('U2', 'F1');
  const fb7Payment = await as('U2').post('/api/payments', { bookingType: 'flight', bookingId: fb7 });
  S.flightBookings.FB7 = { _id: fb7, owner: 'U2', flight: 'F1', paymentIntentId: fb7Payment.paymentIntentId };
  // HB3: same for a hotel hold (U7, Garden City Inn room 201).
  const hb3 = await holdHotel('U7', 'H2A', dates.day(10), dates.day(11));
  const hb3Payment = await as('U7').post('/api/payments', { bookingType: 'hotel', bookingId: hb3 });
  S.hotelBookings.HB3 = { _id: hb3, owner: 'U7', room: 'H2A', paymentIntentId: hb3Payment.paymentIntentId };
  await expireHold('flightbookings', fb7);
  await expireHold('hotelbookings', hb3);

  // HB1 (U1) and the RV1 stays: booked and paid for future nights on R7,
  // then moved before today so they are Completed.
  for (let i = 0; i < RV1_REVIEWERS.length; i++) {
    await bookHotel(rv1Key(i), RV1_REVIEWERS[i], 'R7', dates.day(10 + i), dates.day(11 + i));
  }
  await bookHotel('HB1', 'U1', 'R7', dates.day(22), dates.day(24));
  for (let i = 0; i < RV1_REVIEWERS.length; i++) {
    await moveHotelBooking(S.hotelBookings[rv1Key(i)]._id, today.day(-130 + i * 9));
  }
  await moveHotelBooking(S.hotelBookings.HB1._id, today.day(-6));
  for (const [key, b] of Object.entries(S.hotelBookings)) {
    if (key === 'HB1' || key.startsWith('RV1-')) {
      const view = await as(b.owner).get(`/api/hotel-bookings/${b._id}`);
      if (view.status !== 'Completed') throw new Error(`${key} should be Completed, is ${view.status}`);
    }
  }
  log(`   HB1 (U1, room 107) checked out ${today.day(-4)}; ${RV1_REVIEWERS.length} RV1 stays completed`);

  // Wait for the expiry sweeps (they run every minute).
  await waitFor('FB7 and HB3 to expire', async () => {
    const [f, h] = await Promise.all([
      as('U2').get(`/api/flight-bookings/${fb7}`), as('U7').get(`/api/hotel-bookings/${hb3}`),
    ]);
    return f.status === 'Expired' && h.status === 'Expired';
  });
  await waitFor('the expired PaymentIntents to be cancelled', async () => {
    const [a, b] = await Promise.all([
      stripe.paymentIntents.retrieve(fb7Payment.paymentIntentId), stripe.paymentIntents.retrieve(hb3Payment.paymentIntentId),
    ]);
    return a.status === 'canceled' && b.status === 'canceled';
  }, 180);
  log(`   FB7 (U2) and HB3 (U7) Expired; PaymentIntents ${fb7Payment.paymentIntentId}, ${hb3Payment.paymentIntentId} cancelled`);
}

async function seedReviews() {
  step('RV1: 11 reviews on H1 from completed stays (U1\'s HB1 left unreviewed)');
  const comments = [
    'Spotless rooms and a lovely view of the Nile.', 'Great breakfast, slow check-in.', 'Perfect location for the museum.',
    'Comfortable but the street was noisy at night.', 'Friendly staff, would come back.', 'Best pool in downtown Cairo.',
    'Room was smaller than in the photos.', 'Good value for the price.', 'Excellent service from start to finish.',
    'Average stay, nothing special.', 'Clean, quiet and close to everything.',
  ];
  for (let i = 0; i < RV1_REVIEWERS.length; i++) {
    const id = RV1_REVIEWERS[i];
    const booking = S.hotelBookings[rv1Key(i)];
    const review = await as(id).post(`/api/hotel-bookings/${booking._id}/review`, { rating: RV1_RATINGS[i], comment: comments[i] });
    S.reviews[rv1Key(i)] = { _id: review.id ?? review._id, author: id, rating: RV1_RATINGS[i] };
  }
  const hotel = await as('A1').get(`/api/hotels/${S.hotels.H1._id}`);
  log(`   H1 average rating ${hotel.averageRating} from ${hotel.ratingsCount} reviews`);
}


// ---------------------------------------------------------------------------
// Itineraries I1-I7, I3c; FX1
// ---------------------------------------------------------------------------
const idOf = (doc) => doc.id ?? doc._id;

async function createItinerary(seedId, owner, { title, countries = ['EG'], startDay, startDate, days, visibility = 'private' }) {
  const session = as(owner);
  const created = await session.post('/api/itineraries', { title, countries, startDate: startDate ?? dates.day(startDay) });
  const itineraryId = idOf(created);
  let view = created;
  for (const day of days) {
    view = await session.post(`/api/itineraries/${itineraryId}/days`, { cityId: day.city, notes: day.notes ?? '' });
  }
  if (visibility === 'public') view = await session.patch(`/api/itineraries/${itineraryId}`, { visibility: 'public' });
  const full = await session.get(`/api/itineraries/${itineraryId}`);
  const dayIds = full.days.map((d) => idOf(d));
  S.itineraries[seedId] = { _id: itineraryId, owner, dayIds, title };
  return S.itineraries[seedId];
}

async function addActivity(owner, itinerary, dayIndex, activity, images = []) {
  const session = as(owner);
  const created = await session.post(`/api/itineraries/${itinerary._id}/days/${itinerary.dayIds[dayIndex]}/activities`, activity);
  for (const image of images) await session.upload(`/api/activities/${idOf(created)}/images`, 'image', media(image));
  return created;
}

const addBudget = (owner, itinerary, dayIndex, entry) =>
  as(owner).post(`/api/itineraries/${itinerary._id}/days/${itinerary.dayIds[dayIndex]}/budgets`, entry);

const addTransport = (owner, itinerary, dayIndex, cost) =>
  as(owner).post(`/api/itineraries/${itinerary._id}/transport-costs`, { ...cost, dayId: itinerary.dayIds[dayIndex] });

async function seedItineraries() {
  step('I1-I7: itineraries');
  // I1: U1, private, Egypt, starts D+5, Cairo, Cairo, Luxor, Luxor.
  const i1 = await createItinerary('I1', 'U1', {
    title: 'Cairo and Luxor in four days', startDay: 5,
    days: [
      { city: 'cairo', notes: 'Arrive, check in near Downtown.' }, { city: 'cairo', notes: 'Giza plateau early, before the heat.' },
      { city: 'luxor', notes: 'Morning flight to Luxor, East Bank temples.' }, { city: 'luxor', notes: 'West Bank: Valley of the Kings.' },
    ],
  });
  const i1Activities = [
    { name: 'Egyptian Museum', time: '10:00' }, { name: 'Giza Pyramids and Sphinx', time: '08:00' },
    { name: 'Karnak Temple', time: '16:00' }, { name: 'Valley of the Kings', time: '07:30' },
  ];
  for (let d = 0; d < 4; d++) await addActivity('U1', i1, d, { ...i1Activities[d], description: '' });

  // I2: U1, public, "Nile" in the title, Egypt, 5 days; activities with
  // images, budget entries and transport.
  const i2 = await createItinerary('I2', 'U1', {
    title: 'Five days along the Nile', startDay: 15, visibility: 'public',
    days: [
      { city: 'cairo', notes: 'Old Cairo and the Citadel.' }, { city: 'cairo', notes: 'Khan el-Khalili at night.' },
      { city: 'luxor', notes: 'Sleeper train arrives at 06:00.' }, { city: 'luxor', notes: 'Sunrise balloon over the West Bank.' },
      { city: 'luxor', notes: 'Felucca on the Nile at sunset.' },
    ],
  });
  await addActivity('U1', i2, 0, { name: 'Citadel of Saladin', time: '09:00', cost: { amount: 450, currency: 'EGP' } }, ['image-5-citadel.jpg']);
  await addActivity('U1', i2, 1, { name: 'Khan el-Khalili bazaar', time: '19:00' }, ['image-3-khan-el-khalili.jpg']);
  await addActivity('U1', i2, 2, { name: 'Karnak Temple', time: '08:00', cost: { amount: 600, currency: 'EGP' } }, ['image-1-karnak.jpg']);
  await addActivity('U1', i2, 3, { name: 'Hot-air balloon', time: '05:30', cost: { amount: 3500, currency: 'EGP' } }, ['content-luxor-balloon.jpg']);
  await addActivity('U1', i2, 4, { name: 'Felucca ride', time: '17:00', cost: { amount: 300, currency: 'EGP' } }, ['image-2-felucca.jpg']);
  await addBudget('U1', i2, 0, { category: 'food', amount: 400, currency: 'EGP', note: 'Koshary and juice' });
  await addBudget('U1', i2, 0, { category: 'accommodation', amount: 1800, currency: 'EGP', note: 'Downtown hotel' });
  await addBudget('U1', i2, 3, { category: 'in_city_transport', amount: 250, currency: 'EGP', note: 'Taxi to the launch site' });
  await addTransport('U1', i2, 2, { mode: 'train', fromCityId: 'cairo', toCityId: 'luxor', amount: 1200, currency: 'EGP', note: 'Sleeper train' });

  // I3: U1, public, exactly 60 days; U2 has cloned it (I3c).
  const i3Days = Array.from({ length: 60 }, (_, n) => ({ city: n < 30 ? 'cairo' : 'luxor', notes: `Day ${n + 1}` }));
  await createItinerary('I3', 'U1', { title: 'Sixty days in Egypt', startDay: 40, visibility: 'public', days: i3Days });
  const clone = await as('U2').post(`/api/itineraries/${S.itineraries.I3._id}/clone`, {});
  S.itineraries.I3c = { _id: idOf(clone), owner: 'U2', title: clone.title };

  // I4: U1, private, all in EGP: food 500 + accommodation 2,000 + local
  // transport 300 + one activity costing 700 + intercity transport 1,000
  // = 4,500 EGP, and nothing else.
  const i4 = await createItinerary('I4', 'U1', {
    title: 'Budget weekend: Cairo to Luxor', startDay: 30,
    days: [{ city: 'cairo', notes: '' }, { city: 'luxor', notes: '' }],
  });
  await addBudget('U1', i4, 0, { category: 'food', amount: 500, currency: 'EGP' });
  await addBudget('U1', i4, 0, { category: 'accommodation', amount: 2000, currency: 'EGP' });
  await addBudget('U1', i4, 0, { category: 'in_city_transport', amount: 300, currency: 'EGP' });
  await addActivity('U1', i4, 0, { name: 'Egyptian Museum ticket', cost: { amount: 700, currency: 'EGP' } });
  await addTransport('U1', i4, 1, { mode: 'train', fromCityId: 'cairo', toCityId: 'luxor', amount: 1000, currency: 'EGP' });
  const i4Summary = await as('U1').get(`/api/itineraries/${i4._id}/budget-summary`);
  if (Number(i4Summary.total) !== 4500) throw new Error(`I4 total must be 4,500 EGP, got ${JSON.stringify(i4Summary.total)}`);
  log(`   I4 budget total ${i4Summary.total} ${i4Summary.currency}`);

  // I5: U1, private: food 1,000 EGP + one activity costing 50 USD.
  const i5 = await createItinerary('I5', 'U1', { title: 'Mixed currencies test', startDay: 50, days: [{ city: 'cairo', notes: '' }] });
  await addBudget('U1', i5, 0, { category: 'food', amount: 1000, currency: 'EGP' });
  await addActivity('U1', i5, 0, { name: 'Private Nile dinner cruise', cost: { amount: 50, currency: 'USD' } });

  // I6: U5 public. I7: U2 public (reported in REP4).
  const i6 = await createItinerary('I6', 'U5', { title: 'Cairo stopover between flights', startDay: 60, visibility: 'public', days: [{ city: 'cairo', notes: 'One day between flights.' }] });
  await addActivity('U5', i6, 0, { name: 'Cairo Tower at sunset', time: '17:30' });
  const i7 = await createItinerary('I7', 'U2', { title: 'Luxor on a shoestring', startDay: 70, visibility: 'public', days: [{ city: 'luxor', notes: 'Bike around the West Bank.' }] });
  await addActivity('U2', i7, 0, { name: 'Medinet Habu', time: '09:00' });

  // FX1: today's rates cached by the backend itself (I5 needs USD -> EGP).
  try {
    const summary = await as('U1').get(`/api/itineraries/${i5._id}/budget-summary`);
    const cache = await db.collection('exchange_rates').findOne({});
    note(`FX1 rates cached: rate date ${cache?.rateDate}, fetched ${cache?.fetchedAt?.toISOString()}; I5 total ${summary.total} ${summary.currency}`);
    S.fxReady = true;
  } catch (error) {
    S.fxReady = false;
    note(`FX1 NOT READY: the exchange-rate API failed (${error.status ?? ''} ${error.message.slice(0, 120)}). Set FXRATES_API_KEY in backend/.env, restart the backend and run reapply.cjs --fx.`);
  }
  log(`   ${Object.keys(S.itineraries).join(', ')}`);
}


// ---------------------------------------------------------------------------
// Blog: P1-P15, C1-C3, L1
// ---------------------------------------------------------------------------
// P4-P14: the Seed List asks for 11 different authors but names only seven
// travellers, and only travellers can write posts. These are spread over the
// travellers whose posts stay visible all session: not U5 (a deactivated
// account's posts are hidden). U6's one post is its "published post".
const LUXOR_AUTHORS = ['U2', 'U3', 'U4', 'U6', 'U7', 'U1', 'U2', 'U3', 'U4', 'U7', 'U1']; // P4-P14
// likes + comments per post: all different except P13 = P14 (dates differ).
const LUXOR_SCORES = [3, 5, 7, 9, 11, 4, 6, 8, 10, 12, 12];
const LIKERS = ['U1', 'U2', 'U3', 'U4', 'U5', 'U6', 'U7'];

async function createPost(seedId, author, { title, body, tags, images = [], publish = true, itinerary }) {
  const session = as(author);
  const created = await session.post('/api/posts', { title, body, tags, status: 'draft' });
  const postId = idOf(created);
  for (const image of images) await session.upload(`/api/posts/${postId}/images`, 'image', media(image));
  if (itinerary) await session.patch(`/api/posts/${postId}/itinerary`, { itineraryId: String(itinerary) });
  if (publish) await session.patch(`/api/posts/${postId}`, { status: 'published' });
  S.posts[seedId] = { _id: postId, author, title };
  return S.posts[seedId];
}

async function comment(seedId, author, postKey, body) {
  const created = await as(author).post(`/api/posts/${S.posts[postKey]._id}/comments`, { body });
  if (seedId) S.comments[seedId] = { _id: idOf(created), author, post: postKey };
  return created;
}

async function setPublished(postKey, day) {
  await db.collection('posts').updateOne({ _id: oid(S.posts[postKey]._id) }, { $set: { publishedAt: ctx.zonedToUtc(day, '10:00', 'Africa/Cairo') } });
}

async function seedBlog() {
  step('P1-P15, C1-C3, L1: posts, comments, likes');
  await createPost('P1', 'U1', {
    title: 'Draft: packing list for Egypt in winter', body: 'Layers for cold desert mornings and warm afternoons. Still writing this one.',
    tags: ['egypt', 'packing'], images: ['valid.jpg'], publish: false,
  });
  await createPost('P2', 'U1', {
    title: 'Five days on the Nile: what I would do again',
    body: 'From the Citadel to a felucca at sunset. The full plan is attached as an itinerary.',
    tags: ['egypt', 'nile'], images: ['content-nile-cruise.jpg', 'valid.png'], itinerary: S.itineraries.I2._id,
  });
  await comment('C1', 'U2', 'P2', 'Saving this for my trip in March. Was the felucca worth it?');
  await as('U2').post(`/api/posts/${S.posts.P2._id}/like`, {}); // L1
  await comment('U5-comment', 'U5', 'P2', 'Great tips, thank you!');
  await comment('C2', 'U7', 'P2', 'Buy my tour package, cheapest in Egypt, message me now!!!');
  await createPost('P3', 'U2', { title: 'Street food in Downtown Cairo', body: 'Koshary, hawawshi and fresh sugarcane juice.', tags: ['food', 'cairo'] });
  await comment('C3', 'U6', 'P3', 'This is the worst post I have ever read, nobody cares about your food.');
  await createPost('P15', 'U5', { title: 'One evening at Cairo Tower', body: 'The view over Zamalek at sunset.', tags: ['cairo'] });

  // P4-P14: "Luxor" in the title (search matches title, tags and author),
  // tag luxor, eleven different authors, distinct likes + comments scores.
  const topics = ['Karnak by night', 'balloon at sunrise', 'Valley of the Kings', 'on a budget', 'West Bank by bike', 'Luxor Temple',
    'food guide', 'felucca trips', 'Medinet Habu', 'with kids', 'museum'];
  for (let i = 0; i < 11; i++) {
    const key = `P${4 + i}`;
    const author = LUXOR_AUTHORS[i];
    await createPost(key, author, {
      title: `Luxor ${topics[i]}`, body: `Notes from my trip: ${topics[i]}.`, tags: ['luxor', 'egypt'],
    });
    const score = LUXOR_SCORES[i];
    const likers = LIKERS.filter((u) => u !== author).slice(0, Math.min(6, score));
    for (const liker of likers) await as(liker).post(`/api/posts/${S.posts[key]._id}/like`, {});
    for (let c = likers.length; c < score; c++) {
      const others = LIKERS.filter((u) => u !== author);
      const commenter = others[c % others.length];
      await comment(null, commenter, key, `Thanks for sharing (${c + 1}).`);
    }
    await setPublished(key, today.day(-30 + i * 2));
  }
  // P13 and P14 tie on score; P14 is the newer one.
  await setPublished('P13', today.day(-3));
  await setPublished('P14', today.day(-1));
  const search = await as('U1').get('/api/posts?q=Luxor');
  log(`   "Luxor" search: ${search.total ?? search.meta?.total ?? '?'} posts`);
}


// ---------------------------------------------------------------------------
// Reports REP1-REP4, U3 suspended (audit log), notifications, the U4 lock
// ---------------------------------------------------------------------------
async function seedModeration() {
  step('REP1-REP4 open reports; MOD1 left unreported; U3 suspended; LOG1');
  const report = async (seedId, reporter, contentType, contentId, reason) => {
    const created = await as(reporter).post('/api/reports', { contentType, contentId: String(contentId), reason });
    S.reports[seedId] = { _id: idOf(created), reporter, contentType };
  };
  await report('REP1', 'U1', 'post', S.posts.P5._id, 'Copied text from a travel agency website.');
  await report('REP2', 'U2', 'comment', S.comments.C2._id, 'Spam: advertising a tour package.');
  await report('REP3', 'U6', 'review', S.reviews[rv1Key(3)]._id, 'This review is about a different hotel.');
  await report('REP4', 'U5', 'itinerary', S.itineraries.I7._id, 'The itinerary title is misleading.');
  // U3: suspended by the admin (an audit-log entry, like the six moderator
  // creations above). Its sessions end immediately.
  await as('A1').patch(`/api/admin/accounts/${user('U3')._id}/suspend`, {});
  const logCount = await db.collection('audit_logs').countDocuments();
  if (logCount < 3) throw new Error(`LOG1 needs at least 3 audit entries, found ${logCount}`);
  log(`   4 open reports by different users; audit log has ${logCount} entries`);
}

async function seedNotifications() {
  step('NOT1: U1 unread notifications (confirmation, cancellation/refund, schedule change); U4 lock');
  // A schedule change on F4 by its moderator notifies U1 (FB1). F4 still
  // departs on D+5.
  await as('M1').patch(`/api/flights/${S.flights.F4._id}`, {
    departureLocalDateTime: `${dates.day(5)}T10:30`, arrivalLocalDateTime: `${dates.day(5)}T15:40`,
  });
  await sleep(1000);
  const types = (await db.collection('notifications').find({ userId: oid(user('U1')._id), readAt: null }).project({ type: 1 }).toArray()).map((n) => n.type);
  const has = (re) => types.some((t) => re.test(t));
  const missing = [
    ['booking confirmation', /confirmed/], ['cancellation or refund', /cancel|refund/], ['schedule change', /schedule|chang|delay|time/],
  ].filter(([, re]) => !has(re)).map(([label]) => label);
  if (missing.length) throw new Error(`U1 is missing unread notifications: ${missing.join(', ')} (has ${[...new Set(types)].join(', ')})`);
  log(`   U1 has ${types.length} unread notifications (${[...new Set(types)].join(', ')})`);
  await lockU4();
}

/** U4: five wrong passwords through the login API (lasts 15 minutes). */
async function lockU4() {
  const anon = new Session(env.apiUrl, 'U4');
  for (let i = 0; i < 5; i++) {
    await anon.post('/api/auth/login', { email: user('U4').email, password: `wrong-password-${i}` }, { expect: [400, 401, 403, 423, 429] });
  }
  const u4 = await db.collection('users').findOne({ _id: oid(user('U4')._id) });
  if (!u4.lockUntil || u4.lockUntil <= new Date()) throw new Error('U4 did not lock after 5 failed logins');
  log(`   U4 locked until ${u4.lockUntil.toISOString()} (re-apply right before the slot)`);
}


// ---------------------------------------------------------------------------
// Checks against the Seed List, through the same API the evaluator uses
// ---------------------------------------------------------------------------
const items = (page) => page?.items ?? page?.data ?? page?.results ?? (Array.isArray(page) ? page : []);

async function finalChecks() {
  step('Checks');
  const problems = [];
  const check = (ok, label) => { log(`   ${ok ? 'ok  ' : 'FAIL'} ${label}`); if (!ok) problems.push(label); };
  const u1 = as('U1');
  const flight = async (key) => db.collection('flights').findOne({ _id: oid(S.flights[key]._id) });
  const free = (f, cabin) => { const c = f.cabins.find((x) => x.cabinClass === cabin); return c.totalSeats - c.bookedSeats - c.heldSeats; };

  check(free(await flight('F1'), 'Economy') >= 10, 'F1 has at least 10 free Economy seats');
  check(free(await flight('F3'), 'Economy') === 1, 'F3 has exactly 1 Economy seat available');
  check((await flight('F6')).status === 'Departed', 'F6 is Departed');
  const alt = await u1.get(`/api/flights/search?departureAirport=CAI&arrivalAirport=DXB&departureDate=${dates.day(6)}&adults=1`);
  check(JSON.stringify(alt).includes(plan.FLIGHTS['F4-ALT'].number), 'F4-ALT (BON-CHG) is there to move FB1 or FB3 to');
  const cl = await u1.get(`/api/flights/search?departureAirport=CAI&arrivalAirport=LXR&departureDate=${dates.day(5)}&adults=1`);
  check(JSON.stringify(cl).includes(plan.FLIGHTS.F1.number), `CAI -> LXR on ${dates.day(5)} finds F1`);
  const empty = await u1.get(`/api/flights/search?departureAirport=${plan.EMPTY_SEARCH.from}&arrivalAirport=${plan.EMPTY_SEARCH.to}&departureDate=${dates.day(plan.EMPTY_SEARCH.day)}&adults=1`);
  check(items(empty).length === 0 && !JSON.stringify(empty).includes('flightNumber'), 'EMPTY search returns no flights');

  const rooms = async (hotel, inDay, outDay) => JSON.stringify(await u1.get(`/api/hotels/${S.hotels[hotel]._id}/rooms/available?checkIn=${dates.day(inDay)}&checkOut=${dates.day(outDay)}`));
  const h1 = await rooms('H1', 5, 8);
  check(['R1', 'R2', 'R3'].every((r) => h1.includes(`"${S.rooms[r]._id}"`)), 'R1, R2, R3 free D+5 to D+8');
  check(!h1.includes(`"${S.rooms.R5._id}"`), 'R5 blocked D+5 to D+8');
  check(!(await rooms('H1', 5, 6)).includes(`"${S.rooms.R8._id}"`), 'R8 reserved D+5 to D+6 (HB4)');
  check(!(await rooms('H1', 6, 7)).includes(`"${S.rooms.R4._id}"`), 'R4 reserved D+6 to D+7 (HB5)');
  const h2 = await rooms('H2', 5, 8);
  check(h2.includes(`"${S.rooms.H2A._id}"`) && h2.includes(`"${S.rooms.H2B._id}"`), 'H2 has 2 free rooms D+5 to D+8');
  check((await rooms('H4', 7, 9)).includes(`"${S.rooms.H4A._id}"`), 'H4 (Luxor) has rooms D+7 to D+9');
  const h2view = await u1.get(`/api/hotels/${S.hotels.H2._id}`);
  check(!h2view.ratingsCount, 'H2 has no reviews');
  check((await db.collection('reviews').countDocuments({ hotelId: oid(S.hotels.H1._id) })) >= 11, 'H1 has at least 11 reviews (RV1)');
  check(Object.values(S.reviews).filter((r) => r.author === 'U5').length === 1, 'U5 has one review in RV1');
  check(!(await db.collection('reviews').findOne({ bookingId: oid(S.hotelBookings.HB1._id) })), 'HB1 has no review yet');
  const r6 = await db.collection('rooms').findOne({ _id: oid(S.rooms.R6._id) });
  check(!r6.hasBeenReserved, 'R6 was never reserved');

  const itFlights = await u1.get(`/api/itineraries/${S.itineraries.I1._id}/flights?origin=DXB&tripType=round-trip`);
  const itf = JSON.stringify(itFlights);
  check(itf.includes(plan.FLIGHTS.F10.number) && itf.includes(plan.FLIGHTS.F11.number), 'I1 flight search from DXB finds F10 and F11');
  const itHotels = JSON.stringify(await u1.get(`/api/itineraries/${S.itineraries.I1._id}/hotels?dayId=${S.itineraries.I1.dayIds[2]}&guests=2`));
  check(itHotels.includes(plan.HOTELS.H4.name), 'I1 Luxor day finds H4');
  const i3 = await db.collection('itineraries').findOne({ _id: oid(S.itineraries.I3._id) });
  check(i3.days.length === 60, 'I3 has exactly 60 days');
  const i3c = await db.collection('itineraries').findOne({ _id: oid(S.itineraries.I3c._id) });
  check(String(i3c.clonedFrom?.itineraryId) === String(S.itineraries.I3._id), 'I3c is U2\'s clone of I3');

  const popular = items(await u1.get('/api/posts?q=Luxor&sort=popular&page=1'));
  const page2 = items(await u1.get('/api/posts?q=Luxor&sort=popular&page=2'));
  const order = [...popular, ...page2].map((p) => idOf(p));
  check(order.length === 11, '"Luxor" finds 11 posts (2 pages)');
  check(order.indexOf(S.posts.P14._id) === order.indexOf(S.posts.P13._id) - 1, 'P13 and P14 tie on score; the newer P14 ranks first');
  const open = await db.collection('contentreports').countDocuments({ status: 'open' });
  check(open === 4, '4 open reports (REP1-REP4)');
  check((await db.collection('users').countDocuments()) >= 11, 'at least 11 accounts');
  const fb1 = await u1.get(`/api/flight-bookings/${S.flightBookings.FB1._id}`);
  const hb2 = await u1.get(`/api/hotel-bookings/${S.hotelBookings.HB2._id}`);
  check(fb1.status === 'Confirmed' && hb2.status === 'Confirmed', 'U1 keeps FB1 and HB2 Confirmed');
  const payments = await db.collection('payments').find({ status: 'succeeded' }).project({ stripePaymentIntentId: 1 }).toArray();
  check(payments.length > 0 && payments.every((p) => /^pi_/.test(p.stripePaymentIntentId)), `${payments.length} confirmed bookings paid through Stripe PaymentIntents`);
  if (dates.D === today.D) {
    const fb3 = await as('U2').get(`/api/flight-bookings/${S.flightBookings.FB3._id}/cancellation-preview`);
    const hb4 = await as('U2').get(`/api/hotel-bookings/${S.hotelBookings.HB4._id}/cancellation-preview`);
    check(fb3.refundAmount === 500, `FB3 fallback cancellation refunds 500 (preview ${fb3.refundAmount})`);
    check(hb4.refundAmount === 450, `HB4 fallback cancellation refunds 450 (preview ${hb4.refundAmount})`);
  } else {
    note(`FB3 refunds 500 and HB4 refunds 450 only when cancelled on D (${dates.D}): 3 to 7 days before, 50%. Earlier, the 7-day tier gives 100%.`);
  }
  check(S.fxReady === true, 'FX1 exchange rates cached today');
  S.problems = problems;
  if (problems.length) log(`\n   ${problems.length} check(s) failed: fix them before the evaluation.`);
}

// ---------------------------------------------------------------------------
// Outputs: accounts for the evaluator, notes, ids for reapply.cjs
// ---------------------------------------------------------------------------
async function writeOutputs() {
  step('Outputs');
  fs.mkdirSync(ctx.OUTPUT_DIR, { recursive: true });
  const rows = Object.entries(S.users).map(([id, u]) => ({ id, role: u.role, name: u.name, email: u.email, password: u.password, note: u.note ?? (u.provider ? `Assigned to ${u.provider} only` : '') }));
  const md = [
    `# Evaluation accounts (D = ${dates.D})`, '',
    'Synthetic accounts only. Generated by `scripts/evaluation/seed.cjs`.', '',
    '| Seed ID | Role | Name | Email | Password | Notes |', '| --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${r.id} | ${r.role} | ${r.name} | ${r.email} | \`${r.password}\` | ${r.note} |`),
    '', '## Prepared for live use (not seeded)', '',
    `- NEW-MOD: moderator email \`${plan.LIVE.newModerator.email}\`, temporary password \`${plan.LIVE.newModerator.temporaryPassword}\``,
    `- ACC-S01: live registration email \`${plan.LIVE.newTraveler.email}\`, password \`${plan.LIVE.newTraveler.password}\``,
    `- AL3: airline "${plan.LIVE.airline.name}", code ${plan.LIVE.airline.code}, logo \`media/${plan.LIVE.airline.logo}\``,
    `- H3: hotel "${plan.LIVE.hotel.name}", ${plan.LIVE.hotel.address}, city ${plan.LIVE.hotel.cityId}, ${plan.LIVE.hotel.starClass} stars, photo \`media/${plan.LIVE.hotel.photo}\``,
    '', '## Facts for the evaluator', '', ...S.notes.map((n) => `- ${n}`),
    '', '## Bookings', '',
    '| Seed ID | Owner | Item | Total (EGP) | Reference | Stripe PaymentIntent |', '| --- | --- | --- | --- | --- | --- |',
    ...Object.entries(S.flightBookings).map(([k, b]) => `| ${k} | ${b.owner} | ${b.flight} | ${b.total ?? ''} | ${b.reference ?? ''} | ${b.paymentIntentId ?? ''} |`),
    ...Object.entries(S.hotelBookings).map(([k, b]) => `| ${k} | ${b.owner} | room ${S.rooms[b.room].number} ${b.checkIn ?? ''} | ${b.total ?? ''} | ${b.reference ?? ''} | ${b.paymentIntentId ?? ''} |`),
    '',
  ].join('\n');
  fs.writeFileSync(path.join(ctx.OUTPUT_DIR, 'accounts.md'), md);
  fs.writeFileSync(path.join(ctx.OUTPUT_DIR, 'seed-state.json'), JSON.stringify({
    D: dates.D, seededAt: new Date().toISOString(),
    users: Object.fromEntries(Object.entries(S.users).map(([k, u]) => [k, { _id: String(u._id), email: u.email }])),
    flights: Object.fromEntries(Object.entries(S.flights).map(([k, f]) => [k, String(f._id)])),
    hotels: Object.fromEntries(Object.entries(S.hotels).map(([k, h]) => [k, String(h._id)])),
    rooms: Object.fromEntries(Object.entries(S.rooms).map(([k, r]) => [k, String(r._id)])),
    flightBookings: S.flightBookings, hotelBookings: S.hotelBookings, itineraries: S.itineraries, posts: S.posts,
    comments: S.comments, reviews: S.reviews, reports: S.reports, problems: S.problems,
  }, null, 2));
  // Test files for the upload scenarios (IMG). big.jpg (> 5 MB) is made here
  // rather than stored in git: a real JPEG padded past the limit.
  const files = path.join(ctx.OUTPUT_DIR, 'test-files');
  fs.mkdirSync(files, { recursive: true });
  for (const name of fs.readdirSync(ctx.MEDIA_DIR)) fs.copyFileSync(media(name), path.join(files, name));
  const jpeg = fs.readFileSync(media('valid.jpg'));
  fs.writeFileSync(path.join(files, 'big.jpg'), Buffer.concat([jpeg, Buffer.alloc(5.5 * 1024 * 1024 - jpeg.length, 0)]));
  log(`   ${path.relative(ctx.BACKEND_DIR, path.join(ctx.OUTPUT_DIR, 'accounts.md'))} (give this to the evaluator)`);
  log(`   ${path.relative(ctx.BACKEND_DIR, files)} (valid.jpg, valid.png, doc.pdf, big.jpg, 6 images, logos)`);
}

module.exports = { main };
if (require.main === module) {
  main().catch((error) => {
    console.error(`\nSeed failed: ${error.stack || error.message}`);
    process.exitCode = 1;
  });
}
