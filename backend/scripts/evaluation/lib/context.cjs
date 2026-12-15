/**
 * Shared setup for the evaluation scripts: backend/.env, the database, the
 * evaluation date D and a few small helpers.
 */
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const dotenv = require('dotenv');
const mongoose = require('mongoose');

const BACKEND_DIR = path.join(__dirname, '..', '..', '..');
const EVAL_DIR = path.join(__dirname, '..');
const OUTPUT_DIR = path.join(EVAL_DIR, 'output');
const MEDIA_DIR = path.join(EVAL_DIR, 'media');

/** The platform's time zone: every D+N date is a Cairo calendar date. */
const PLATFORM_TZ = 'Africa/Cairo';

function loadEnv() {
  const envPath = path.join(BACKEND_DIR, '.env');
  // Variables already set in the shell win over the file, so the scripts can
  // also run against another database without editing backend/.env.
  if (fs.existsSync(envPath)) dotenv.config({ path: envPath, quiet: true });
  const required = ['MONGODB_URI', 'JWT_SECRET', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'];
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length) throw new Error(`Set ${missing.join(', ')} in backend/.env (copy .env.example)`);
  if (!/^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY)) {
    throw new Error('STRIPE_SECRET_KEY must be a Stripe test-mode key');
  }
  return {
    mongoUri: process.env.MONGODB_URI,
    apiUrl: (process.env.EVAL_API_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, ''),
    stripeKey: process.env.STRIPE_SECRET_KEY,
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
  };
}

/** Reads `--name value` / `--name=value` / `--flag` arguments. */
function args(argv = process.argv.slice(2)) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const m = argv[i].match(/^--([^=]+)(?:=(.*))?$/);
    if (!m) continue;
    if (m[2] !== undefined) out[m[1]] = m[2];
    else if (argv[i + 1] && !argv[i + 1].startsWith('--')) out[m[1]] = argv[++i];
    else out[m[1]] = true;
  }
  return out;
}

/**
 * The evaluation date D as a YYYY-MM-DD string. D+N helpers return Cairo
 * calendar dates; `at(n, 'HH:mm')` returns that local time in Cairo as a
 * JavaScript Date (UTC instant).
 */
function evaluationDate(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('Pass the evaluation date: --date YYYY-MM-DD');
  }
  const [y, m, d] = value.split('-').map(Number);
  const base = Date.UTC(y, m - 1, d);
  if (new Date(base).toISOString().slice(0, 10) !== value) throw new Error(`Invalid date ${value}`);
  const day = (n) => new Date(base + n * 86400000).toISOString().slice(0, 10);
  const at = (n, time = '00:00', tz = PLATFORM_TZ) => zonedToUtc(day(n), time, tz);
  return { D: value, day, at };
}

/** Local wall time in an IANA zone -> UTC Date (no external libraries). */
function zonedToUtc(date, time, tz) {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  let guess = Date.UTC(y, mo - 1, d, h, mi);
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
      }).formatToParts(new Date(guess)).map((p) => [p.type, p.value]),
    );
    const shown = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    guess += Date.UTC(y, mo - 1, d, h, mi) - shown;
  }
  return new Date(guess);
}

async function connect(mongoUri) {
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 20000 });
  return mongoose.connection.db;
}

const log = (...parts) => console.log(...parts);
const step = (title) => console.log(`\n== ${title}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = {
  BACKEND_DIR, EVAL_DIR, OUTPUT_DIR, MEDIA_DIR, PLATFORM_TZ,
  loadEnv, args, evaluationDate, zonedToUtc, connect, mongoose, log, step, sleep,
};
