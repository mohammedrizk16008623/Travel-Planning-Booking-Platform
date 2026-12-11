#!/usr/bin/env node
/**
 * Re-creates the Seed List rows that expire ("Re-apply"), right before the
 * evaluation slot. Run with no option to re-apply everything except --session.
 *
 *   node scripts/evaluation/reapply.cjs                  # --lock --hold --fx (before the browsers)
 *   node scripts/evaluation/reapply.cjs --lock           # U4: 5 failed logins, locked 15 min
 *   node scripts/evaluation/reapply.cjs --hold           # HOLD-F5: a 10-minute Pending Payment hold on F5
 *   node scripts/evaluation/reapply.cjs --session        # S1: U2's session idle for 31 minutes
 *   node scripts/evaluation/reapply.cjs --fx             # FX1: today's exchange rates cached
 *   node scripts/evaluation/reapply.cjs --fx-stale       # FXF: cache moved to yesterday (see below)
 *   node scripts/evaluation/reapply.cjs --fx-clear       # FXF: no cached rates at all
 *
 * --session: log in as U2 in the browser first. This marks that session's
 * last request as 31 minutes old, so U2's next request is refused (ACC-06).
 *
 * FX failure (FXF), without exposing the key: set
 *   FXRATES_API_URL=https://fxrates.invalid/latest
 * in backend/.env and restart the backend, then run --fx-stale (the budget
 * shows the last cached rates, marked stale) or --fx-clear (the budget
 * reports that rates are unavailable). Afterwards restore FXRATES_API_URL,
 * restart, and run --fx.
 *
 * Each account has one session at a time. --lock, --hold and --session do not
 * log in as U1 or U2. --fx logs in as U1 (I5 is U1's itinerary), which ends
 * any other U1 session: run it before logging U1 in in the browser.
 */
'use strict';
const ctx = require('./lib/context.cjs');
const { Session } = require('./lib/api.cjs');
const plan = require('./lib/plan.cjs');

const { step, log } = ctx;
const byId = Object.fromEntries(plan.TRAVELERS.map((t) => [t.id, t]));

async function main() {
  const a = ctx.args();
  const env = ctx.loadEnv();
  const db = await ctx.connect(env.mongoUri);
  const all = !a.lock && !a.hold && !a.session && !a.fx && !a['fx-stale'] && !a['fx-clear'];
  const users = db.collection('users');
  const find = async (id) => {
    const u = await users.findOne({ email: byId[id].email });
    if (!u) throw new Error(`${id} (${byId[id].email}) not found: run seed.cjs first`);
    return u;
  };
  try {
    if (all || a.lock) {
      step('U4: locked (5 failed logins, 15 minutes)');
      const u4 = await find('U4');
      await users.updateOne({ _id: u4._id }, { $set: { failedLoginAttempts: 0, lockUntil: null } });
      const anon = new Session(env.apiUrl, 'U4');
      for (let i = 0; i < 5; i++) {
        await anon.post('/api/auth/login', { email: byId.U4.email, password: `wrong-password-${i}` }, { expect: [400, 401, 403, 423, 429] });
      }
      const after = await users.findOne({ _id: u4._id });
      if (!after.lockUntil || after.lockUntil <= new Date()) throw new Error('U4 did not lock');
      log(`   U4 locked until ${after.lockUntil.toISOString()}`);
    }

    if (all || a.hold) {
      step('HOLD-F5: Pending Payment hold on F5 (10 minutes)');
      const f5 = await db.collection('flights').findOne({ flightNumber: plan.FLIGHTS.F5.number, status: { $ne: 'Cancelled' } });
      if (!f5) throw new Error(`F5 (${plan.FLIGHTS.F5.number}) not found or already cancelled: reset first`);
      const holder = await Session.login(env.apiUrl, byId.U7.email, byId.U7.password);
      const hold = await holder.post('/api/flight-bookings/hold', {
        segments: [{ flightId: String(f5._id), cabinClass: 'Economy' }], passengers: { adults: 1, children: 0, infants: 0 },
      });
      const bookingId = hold.id ?? hold._id ?? hold.bookingId;
      await holder.post('/api/flight-bookings', {
        bookingId, acceptPolicies: true,
        passengers: [{ type: 'adult', firstName: 'Nour', lastName: 'Khaled', dateOfBirth: '1996-02-14', nationality: 'EG', passportNumber: 'A7766554', passportExpiry: '2030-01-01', extraBags: 0 }],
      });
      const booking = await db.collection('flightbookings').findOne({ _id: new ctx.mongoose.Types.ObjectId(bookingId) });
      log(`   U7's hold ${bookingId} on ${plan.FLIGHTS.F5.number}, expires ${booking.holdExpiresAt.toISOString()} - run FLT-S08 before then`);
    }

    if (a.session) {
      step('S1: U2 session idle for more than 30 minutes');
      const u2 = await users.findOne({ email: byId.U2.email }, { projection: { activeSessionId: 1, lastSessionActivity: 1 } });
      if (!u2?.activeSessionId) throw new Error('U2 has no active session: log in as U2 in the browser first, then run --session');
      const idle = new Date(Date.now() - 31 * 60000);
      await users.updateOne({ _id: u2._id }, { $set: { lastSessionActivity: idle } });
      log(`   U2's last activity set to ${idle.toISOString()}: the next request in that browser is refused`);
    }

    if (all || a.fx) {
      step('FX1: today\'s exchange rates cached');
      const u1 = await find('U1');
      const i5 = await db.collection('itineraries').findOne({ ownerId: u1._id, title: 'Mixed currencies test' });
      if (!i5) throw new Error('I5 not found: run seed.cjs first');
      const session = await Session.login(env.apiUrl, byId.U1.email, byId.U1.password);
      try {
        await session.get(`/api/itineraries/${i5._id}/budget-summary`);
      } catch (error) {
        throw new Error(`The exchange-rate API failed (${error.message.slice(0, 160)}). Check FXRATES_API_KEY and FXRATES_API_URL, restart the backend, try again.`);
      }
      const cache = await db.collection('exchange_rates').findOne({});
      const ok = cache && new Date(cache.fetchedAt).toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10);
      if (!ok) throw new Error('Rates were not cached today');
      log(`   rates cached: rate date ${cache.rateDate}, fetched ${cache.fetchedAt.toISOString()}, EGP ${cache.rates.EGP}, USD ${cache.rates.USD}`);
    }

    if (a['fx-stale']) {
      step('FXF: cached rates moved to yesterday');
      const res = await db.collection('exchange_rates').updateMany({}, { $set: { fetchedAt: new Date(Date.now() - 86400000) } });
      if (!res.matchedCount) throw new Error('No cached rates to make stale: run --fx first');
      log('   With FXRATES_API_URL pointing nowhere, the next budget summary uses these rates and marks them stale.');
    }

    if (a['fx-clear']) {
      step('FXF: cached rates removed');
      const res = await db.collection('exchange_rates').deleteMany({});
      log(`   removed ${res.deletedCount} cache document(s). With FXRATES_API_URL pointing nowhere, mixed-currency budgets report rates unavailable.`);
    }
  } finally {
    await ctx.mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(`\nReapply failed: ${error.message}`);
  process.exitCode = 1;
});
