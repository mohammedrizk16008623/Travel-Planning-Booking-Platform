/**
 * GIU Software Project I — canonical location reference seed.
 * Source: https://docs.google.com/spreadsheets/d/1SlKUTRqlHuBJAMC-Z-QOZzSrzKpGHT_TgQUI5gVm-BA/edit
 * Retrieved: 2026-10-31; re-checked 2026-12-11 (Luxor city and LXR airport
 * added upstream). No synthetic rows or generated reference identifiers.
 * Rows are stored exactly as supplied, including the sheet's own casing:
 * the LXR airport row says city_id "Luxor" while the city row is "luxor".
 * Run from backend/: node scripts/seed-reference-data.cjs
 * Verify only: node scripts/seed-reference-data.cjs --verify
 * Requires mongoose and dotenv installed in backend/.
 */
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const envPath = path.join(__dirname, '..', '.env');
if (!fs.existsSync(envPath)) throw new Error('Missing backend/.env');
dotenv.config({ path: envPath, quiet: true });
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI missing in backend/.env');

// Preserve official field names and identifier strings exactly as supplied.
const countries = [
  { code: 'EG', name: 'Egypt', currency: 'EGP' },
  { code: 'AE', name: 'United Arab Emirates', currency: 'AED' },
  { code: 'GB', name: 'United Kingdom', currency: 'GBP' },
  { code: 'US', name: 'United States', currency: 'USD' },
  { code: 'FR', name: 'France', currency: 'EUR' },
  { code: 'DE', name: 'Germany', currency: 'EUR' },
  { code: 'JP', name: 'Japan', currency: 'JPY' },
  { code: 'SA', name: 'Saudi Arabia', currency: 'SAR' },
];
const cities = [
  { city_id: 'cairo', name: 'Cairo', country_code: 'EG' },
  { city_id: 'dubai', name: 'Dubai', country_code: 'AE' },
  { city_id: 'london', name: 'London', country_code: 'GB' },
  { city_id: 'new_york', name: 'New York', country_code: 'US' },
  { city_id: 'paris', name: 'Paris', country_code: 'FR' },
  { city_id: 'tokyo', name: 'Tokyo', country_code: 'JP' },
  { city_id: 'riyadh', name: 'Riyadh', country_code: 'SA' },
  { city_id: 'frankfurt', name: 'Frankfurt', country_code: 'DE' },
  { city_id: 'luxor', name: 'Luxor', country_code: 'EG' },
];
const airports = [
  { iata_code: 'CAI', name: 'Cairo International Airport', city_id: 'cairo', country_code: 'EG', time_zone: 'Africa/Cairo' },
  { iata_code: 'DXB', name: 'Dubai International Airport', city_id: 'dubai', country_code: 'AE', time_zone: 'Asia/Dubai' },
  { iata_code: 'LHR', name: 'Heathrow Airport', city_id: 'london', country_code: 'GB', time_zone: 'Europe/London' },
  { iata_code: 'JFK', name: 'John F. Kennedy International Airport', city_id: 'new_york', country_code: 'US', time_zone: 'America/New_York' },
  { iata_code: 'CDG', name: 'Charles de Gaulle Airport', city_id: 'paris', country_code: 'FR', time_zone: 'Europe/Paris' },
  { iata_code: 'HND', name: 'Haneda Airport', city_id: 'tokyo', country_code: 'JP', time_zone: 'Asia/Tokyo' },
  { iata_code: 'RUH', name: 'King Khalid International Airport', city_id: 'riyadh', country_code: 'SA', time_zone: 'Asia/Riyadh' },
  { iata_code: 'FRA', name: 'Frankfurt Airport', city_id: 'frankfurt', country_code: 'DE', time_zone: 'Europe/Berlin' },
  { iata_code: 'LXR', name: 'Luxor Airport', city_id: 'Luxor', country_code: 'EG', time_zone: 'Africa/Cairo' },
];
const attractions = [
  { attraction_id: 'att-1', name: 'Giza Pyramids and Sphinx', city_id: 'cairo' },
  { attraction_id: 'att-2', name: 'Burj Khalifa Observation Deck', city_id: 'dubai' },
  { attraction_id: 'att-3', name: 'British Museum', city_id: 'london' },
  { attraction_id: 'att-4', name: 'Central Park', city_id: 'new_york' },
  { attraction_id: 'att-5', name: 'Louvre Museum', city_id: 'paris' },
  { attraction_id: 'att-6', name: 'Senso-ji Temple', city_id: 'tokyo' },
  { attraction_id: 'att-7', name: 'Kingdom Centre Tower (Sky Bridge)', city_id: 'riyadh' },
  { attraction_id: 'att-8', name: 'Römerberg', city_id: 'frankfurt' },
];
const datasets = [
  { collection: 'countries', key: 'code', rows: countries },
  { collection: 'cities', key: 'city_id', rows: cities },
  { collection: 'airports', key: 'iata_code', rows: airports },
  { collection: 'attractions', key: 'attraction_id', rows: attractions },
];
function validateSource() {
  for (const { collection, key, rows } of datasets) {
    const ids = rows.map(r => r[key]);
    if (ids.some(x => !x || typeof x !== 'string') || new Set(ids).size !== rows.length) {
      throw new Error(`Missing/duplicate ${key} in ${collection}`);
    }
  }
  const countryIds = new Set(countries.map(x => x.code));
  // City references are compared without case: the official LXR row says
  // "Luxor" for the city whose id is "luxor".
  const cityById = new Map(cities.map(x => [x.city_id.toLowerCase(), x]));
  for (const c of cities) if (!countryIds.has(c.country_code)) throw new Error(`Unknown country: ${c.city_id}`);
  for (const a of airports) {
    const city = cityById.get(a.city_id.toLowerCase());
    if (!city || city.country_code !== a.country_code) throw new Error(`Airport location mismatch: ${a.iata_code}`);
  }
  for (const a of attractions) if (!cityById.has(a.city_id.toLowerCase())) throw new Error(`Unknown attraction city: ${a.attraction_id}`);
}
async function seed() {
  for (const { collection, key, rows } of datasets) {
    const dbcol = mongoose.connection.db.collection(collection);
    await dbcol.createIndex({ [key]: 1 }, { unique: true, name: `${key}_unique` });
    const operations = rows.map(({ ...row }) => ({
      updateOne: {
        filter: { [key]: row[key] },
        update: { $set: row },
        upsert: true,
      }
    }));
    const res = await dbcol.bulkWrite(operations, { ordered: true });
    console.log(`${collection}: official=${rows.length}, inserted=${res.upsertedCount}, updated=${res.modifiedCount}, existing=${res.matchedCount}`);
  }
}
async function verify() {
  let allGood = true;
  for (const { collection, key, rows } of datasets) {
    const dbcol = mongoose.connection.db.collection(collection);
    const stored = await dbcol.find({ [key]: { $in: rows.map(r => r[key]) } }).toArray();
    const byId = new Map(stored.map(r => [r[key], r]));
    const problems = [];
    for (const expected of rows) {
      const actual = byId.get(expected[key]);
      if (!actual) problems.push(`missing ${expected[key]}`);
      else for (const [k, v] of Object.entries(expected)) {
        if (actual[k] !== v) problems.push(`${expected[key]} has incorrect ${k}`);
      }
    }
    const total = await dbcol.countDocuments();
    console.log(`${collection}: ${stored.length}/${rows.length} reference records valid; total documents in collection=${total}; ${problems.length ? problems.join('; ') : 'PASS'}`);
    if (problems.length) allGood = false;
  }
  if (!allGood) throw new Error('Reference data verification failed');
}
async function main() {
  validateSource();
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  try {
    if (!process.argv.includes('--verify')) await seed();
    await verify();
  } finally { await mongoose.disconnect(); }
}
main().catch(e => { console.error(`${e.name}: ${e.message}`); process.exitCode = 1; });
