/**
 * Test data for trying the flight booking pages by hand (FLT-06, FLT-09,
 * FLT-19, FLT-21 to FLT-23, FLT-25 to FLT-27, FLT-29, GEN-01).
 *
 * Goes through the running backend's own routes, so every rule and
 * validation applies. It creates, or reuses on a second run:
 *   - an airline with a baggage policy and refund tiers (admin)
 *   - an airline moderator assigned to it (admin, ACC-13)
 *   - five flights with cabins: an outbound and a return between Cairo and
 *     Dubai, a cheaper one each way a day later (to change to, FLT-27), and
 *     a small Cairo to Paris flight (the moderator)
 *   - a registered traveller
 * and prints the sign-ins and the links that start a booking.
 *
 * Needs the backend running and the admin seeded (npm run seed:admin).
 * Reads backend/.env:
 *   ADMIN_EMAIL, ADMIN_PASSWORD  the seeded admin
 *   DEMO_PASSWORD                password for the demo moderator and
 *                                traveller; generated and printed when unset
 *   DEMO_AIRLINE_CODE            two-letter airline code, default ZZ
 *   DEMO_TRAVELLER_EMAIL         default traveller.demo@example.test; use an
 *                                inbox you can open when sign-up asks for
 *                                email verification
 *   BACKEND_URL                  default http://localhost:3000
 *
 * Run from backend/: npm run seed:flight-demo
 * Do not run it against the team database without asking the team first.
 */
const path = require('node:path');
const crypto = require('node:crypto');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const BASE = (process.env.BACKEND_URL || 'http://localhost:3000').replace(/\/$/, '');
const CODE = (process.env.DEMO_AIRLINE_CODE || 'ZZ').trim().toUpperCase();
const MODERATOR = `airline.demo.${CODE.toLowerCase()}@example.test`;
const TRAVELLER = (process.env.DEMO_TRAVELLER_EMAIL || 'traveller.demo@example.test').trim().toLowerCase();
const generated = !process.env.DEMO_PASSWORD;
const PASSWORD = process.env.DEMO_PASSWORD || `Demo-${crypto.randomBytes(6).toString('hex')}7`;

class ApiError extends Error {
  constructor(method, route, status, body) {
    super(`${method} ${route} answered ${status}: ${typeof body === 'string' ? body : JSON.stringify(body)}`);
    this.status = status;
    this.body = body;
  }
}

/** One signed-in user: keeps the backend's cookies between calls. */
function session() {
  let cookie = '';
  return async function call(method, route, body) {
    let res;
    try {
      res = await fetch(`${BASE}/api${route}`, {
        method,
        headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Error(`Cannot reach the backend at ${BASE}. Start it first (npm run start:dev).`);
    }
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    const text = await res.text();
    let data = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON */
    }
    if (!res.ok) throw new ApiError(method, route, res.status, data);
    return data;
  };
}

const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const items = (page) => (Array.isArray(page) ? page : (page?.items ?? []));

/**
 * Gives an existing demo account (an @example.test address only, never a real
 * one) this run's password through the admin reset (ACC-07a). Returns false
 * when no such account exists.
 */
async function resetDemoAccount(admin, user, email) {
  if (!email.endsWith('@example.test')) return false;
  const found = await admin('GET', `/admin/accounts?search=${encodeURIComponent(email)}`);
  const account = (found?.data ?? []).find((a) => a.email === email);
  if (!account) return false;
  const { temporaryPassword } = await admin('POST', `/admin/users/${account.id}/reset-password`);
  await user('POST', '/auth/change-temporary-password', { email, temporaryPassword, newPassword: PASSWORD });
  return true;
}

async function main() {
  if (!/^[A-Z0-9]{2}$/.test(CODE)) throw new Error('DEMO_AIRLINE_CODE must be two letters or digits.');
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD in backend/.env and run npm run seed:admin first.');

  // The moderator, and through it the airline, may exist from an earlier run.
  const moderator = session();
  let airline;
  try {
    await moderator('POST', '/auth/login', { email: MODERATOR, password: PASSWORD });
    airline = await moderator('GET', '/airlines/mine');
    console.log(`Reusing airline ${airline.name} (${airline.code}) and its moderator.`);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
  }

  if (!airline) {
    const admin = session();
    await admin('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    if (await resetDemoAccount(admin, moderator, MODERATOR)) {
      // An earlier run stopped before it printed the password: the moderator
      // now has this run's password.
      await moderator('POST', '/auth/login', { email: MODERATOR, password: PASSWORD });
      airline = await moderator('GET', '/airlines/mine');
      console.log(`Reusing airline ${airline.name} (${airline.code}); its moderator now has the password below.`);
    } else {
      try {
        airline = await admin('POST', '/airlines', { name: `Demo Air ${CODE}`, code: CODE });
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          throw new Error(`Airline code ${CODE} belongs to another airline. Set DEMO_AIRLINE_CODE in backend/.env to a free two-letter code.`);
        }
        throw e;
      }
      const temporary = `Temp-${crypto.randomBytes(6).toString('hex')}3`;
      await admin('POST', '/admin/moderators', {
        name: `Demo Air ${CODE} moderator`,
        email: MODERATOR,
        role: 'airline_moderator',
        providerId: airline.id,
        temporaryPassword: temporary,
      });
      await moderator('POST', '/auth/change-temporary-password', {
        email: MODERATOR,
        temporaryPassword: temporary,
        newPassword: PASSWORD,
      });
      await moderator('POST', '/auth/login', { email: MODERATOR, password: PASSWORD });
      console.log(`Created airline Demo Air ${CODE} and its moderator.`);
    }
  }

  // Policies: set every run, so they are always the ones the checks expect.
  await moderator('PUT', `/airlines/${airline.id}/baggage-policy`, { extraBagPrice: 450, maxExtraBagsPerPassenger: 2 });
  await moderator('PUT', `/airlines/${airline.id}/cancellation-policy`, {
    tiers: [
      { daysBeforeDeparture: 14, refundPercentage: 90 },
      { daysBeforeDeparture: 3, refundPercentage: 50 },
      { daysBeforeDeparture: 1, refundPercentage: 20 },
    ],
  });

  // Flights: reuse upcoming Scheduled ones with the same number.
  const upcoming = [];
  for (let page = 1; page <= 20; page++) {
    const list = await moderator('GET', `/flights/mine?when=upcoming&page=${page}`);
    upcoming.push(...items(list));
    if (!list?.meta || page >= list.meta.totalPages) break;
  }
  const economy = (seats, price) => ({ cabinClass: 'Economy', totalSeats: seats, price, freeBaggageAllowance: 1, maxWeightPerBagKg: 23 });
  const business = (seats, price) => ({ cabinClass: 'Business', totalSeats: seats, price, freeBaggageAllowance: 2, maxWeightPerBagKg: 32 });
  const plan = [
    { key: 'outbound', number: `${CODE}101`, from: 'CAI', to: 'DXB', days: 20, dep: '09:15', arr: '13:40', cabins: [economy(120, 6200), business(16, 18400)] },
    { key: 'return', number: `${CODE}102`, from: 'DXB', to: 'CAI', days: 27, dep: '15:30', arr: '17:20', cabins: [economy(120, 5900), business(16, 17600)] },
    // FLT-27: a later, cheaper flight each way to change a booking to
    { key: 'outboundLater', number: `${CODE}103`, from: 'CAI', to: 'DXB', days: 21, dep: '19:05', arr: '23:30', cabins: [economy(120, 5400), business(16, 17200)] },
    { key: 'returnLater', number: `${CODE}104`, from: 'DXB', to: 'CAI', days: 28, dep: '08:40', arr: '10:30', cabins: [economy(120, 5600), business(16, 17000)] },
    { key: 'paris', number: `${CODE}220`, from: 'CAI', to: 'CDG', days: 5, dep: '02:10', arr: '06:55', cabins: [economy(4, 9800)] },
  ];
  const flights = {};
  for (const f of plan) {
    const found = upcoming.find((x) => x.flightNumber === f.number && x.status === 'Scheduled');
    if (found) {
      flights[f.key] = found.id;
      continue;
    }
    const created = await moderator('POST', '/flights', {
      flightNumber: f.number,
      departureAirport: f.from,
      arrivalAirport: f.to,
      departureLocalDateTime: `${day(f.days)}T${f.dep}`,
      arrivalLocalDateTime: `${day(f.days)}T${f.arr}`,
    });
    for (const cabin of f.cabins) await moderator('POST', `/flights/${created.id}/cabins`, cabin);
    flights[f.key] = created.id;
    console.log(`Created flight ${f.number} ${f.from} to ${f.to} on ${day(f.days)}.`);
  }

  // Traveller: register, or check the existing one can sign in.
  const traveller = session();
  let travellerNote = 'ready';
  try {
    const result = await traveller('POST', '/auth/register', {
      name: 'Demo Traveller',
      email: TRAVELLER,
      password: PASSWORD,
      termsAccepted: true,
      privacyAccepted: true,
    });
    if (result?.emailVerificationRequired) {
      travellerNote = 'registered, but email verification is on: open the link sent to this address (set DEMO_TRAVELLER_EMAIL to an inbox you can read)';
    }
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 409) throw e;
    try {
      await traveller('POST', '/auth/login', { email: TRAVELLER, password: PASSWORD });
    } catch (loginError) {
      const admin = session();
      await admin('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
      if (loginError.status === 401 && (await resetDemoAccount(admin, traveller, TRAVELLER))) {
        travellerNote = 'ready; its password was reset to the one below';
      } else {
        travellerNote = `already registered, but sign-in failed (${loginError.status}); it may use another password or need email verification`;
      }
    }
  }

  const site = process.env.FRONTEND_URL || 'http://localhost:3001';
  console.log('');
  console.log('Demo data is ready.');
  console.log(`  Airline moderator: ${MODERATOR}`);
  console.log(`  Traveller:         ${TRAVELLER} (${travellerNote})`);
  console.log(`  Password for both: ${PASSWORD}${generated ? '   <- add DEMO_PASSWORD=<this> to backend/.env so a second run reuses them' : ''}`);
  console.log('');
  console.log('Start a booking:');
  console.log(`  Round trip:  ${site}/flight-bookings/new?flight=${flights.outbound}&return=${flights.return}`);
  console.log(`  One way:     ${site}/flight-bookings/new?flight=${flights.paris}   (4 seats, departs in 5 days: 50% refund tier)`);
  console.log(`  Airline:     ${site}/account/airline`);
  console.log(`  Change flight (FLT-27): pay a booking, then use "Change a flight" on it; ${CODE}103 and ${CODE}104 fly a day later for less.`);
}

main().catch((error) => {
  console.error(error.message || error);
  // exitCode, not exit(): exiting with fetch sockets open aborts Node on Windows
  process.exitCode = 1;
});
