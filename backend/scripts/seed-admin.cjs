/**
 * ACC-18: admin accounts are created only by this seed, never by
 * registration.
 *
 * Reads ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD from backend/.env
 * (git-ignored; see .env.example) and creates that admin if it does not
 * exist yet. Running it again changes nothing.
 *
 * Run from backend/: npm run seed:admin
 */
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const bcrypt = require('bcrypt');

/** Same rules as registration (ACC-01). */
const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
const EMAIL_RULE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Checks the three settings and returns them cleaned up. Throws on a problem. */
function readAdminSettings(env) {
  const name = (env.ADMIN_NAME || '').trim();
  const email = (env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = env.ADMIN_PASSWORD || '';
  const problems = [];
  if (!name) problems.push('ADMIN_NAME is missing');
  if (!EMAIL_RULE.test(email)) problems.push('ADMIN_EMAIL is missing or not an email');
  if (!PASSWORD_RULE.test(password)) {
    problems.push('ADMIN_PASSWORD must have at least 8 characters, a letter and a digit');
  }
  if (problems.length > 0) {
    throw new Error(`Admin seed settings in backend/.env: ${problems.join('; ')}`);
  }
  return { name, email, password };
}

/** The users-collection document for a new admin (same fields as User). */
function buildAdminDocument({ name, email, passwordHash }, now = new Date()) {
  return {
    name,
    email,
    passwordHash,
    role: 'admin',
    status: 'active',
    termsAccepted: true,
    privacyAccepted: true,
    failedLoginAttempts: 0,
    lockUntil: null,
    mustChangePassword: false,
    refreshTokenHash: null,
    lastSessionActivity: null,
    activeSessionId: null,
    phone: null,
    preferredCurrency: 'EGP',
    createdAt: now,
    updatedAt: now,
    __v: 0,
  };
}

/**
 * Creates the admin in `users` (a MongoDB collection) unless that email
 * exists. An existing NON-admin account with the email is an error: the
 * seed never promotes an account.
 */
async function seedAdmin(users, settings, hash = (p) => bcrypt.hash(p, 12)) {
  const existing = await users.findOne(
    { email: settings.email },
    { projection: { role: 1 } },
  );
  if (existing) {
    if (existing.role !== 'admin') {
      throw new Error(
        `${settings.email} is already registered as a ${existing.role}; choose another ADMIN_EMAIL`,
      );
    }
    return { created: false };
  }
  const passwordHash = await hash(settings.password);
  try {
    await users.insertOne(buildAdminDocument({ ...settings, passwordHash }));
  } catch (error) {
    // Registered by someone else at the same moment (unique email index).
    if (error && error.code === 11000) {
      throw new Error(`${settings.email} was registered meanwhile; run the seed again`);
    }
    throw error;
  }
  return { created: true };
}

async function main() {
  const mongoose = require('mongoose');
  const dotenv = require('dotenv');
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) throw new Error('Missing backend/.env');
  dotenv.config({ path: envPath, quiet: true });
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI missing in backend/.env');
  const settings = readAdminSettings(process.env);

  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
  try {
    const users = mongoose.connection.db.collection('users');
    // The same unique index the User schema declares, in case the app has
    // never started against this database yet.
    await users.createIndex({ email: 1 }, { unique: true });
    const { created } = await seedAdmin(users, settings);
    console.log(
      created
        ? `Admin ${settings.email} created.`
        : `Admin ${settings.email} already exists; nothing changed.`,
    );
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(`${e.name}: ${e.message}`);
    process.exitCode = 1;
  });
}

module.exports = { readAdminSettings, buildAdminDocument, seedAdmin };
