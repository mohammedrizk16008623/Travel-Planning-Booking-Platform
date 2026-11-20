/**
 * One-off repair for data written while the schemas used
 * `@Prop({ type: Types.ObjectId })`. With @nestjs/mongoose 12 that made the
 * id fields untyped, so an id passed as a string was SAVED as a string. Now
 * that the fields are real ObjectId fields, Mongoose searches them with
 * ObjectIds and would never find those strings.
 *
 * This finds id fields that hold a 24-character hex string and turns them
 * into ObjectIds. Without --apply it only reports what it would change.
 *
 * Run from backend/:
 *   node scripts/fix-string-object-ids.cjs            (report only)
 *   node scripts/fix-string-object-ids.cjs --apply    (change the data)
 */
'use strict';
const path = require('node:path');
const fs = require('node:fs');

/** collection -> id field paths (dots go into sub-documents and arrays). */
const ID_FIELDS = {
  audit_logs: ['adminId'],
  contentreports: ['reporterId', 'contentId', 'resolvedBy'],
  airlines: ['moderatorId'],
  posts: ['authorId', 'itineraryId'],
  postcomments: ['postId', 'authorId'],
  postlikes: ['postId', 'userId'],
  flightbookings: [
    'userId',
    'flightIds',
    'segments.flightId',
    'segments.airlineId',
    'pendingChange.segment.flightId',
    'pendingChange.segment.airlineId',
  ],
  flights: ['airlineId'],
  hotelbookings: ['userId', 'hotelId', 'rooms.roomId'],
  reviews: ['bookingId', 'hotelId', 'userId', 'moderatorReplyBy'],
  hotels: ['moderatorId'],
  rooms: ['hotelId'],
  roomavailabilities: ['hotelId', 'roomId'],
  itineraries: ['ownerId', 'clonedFrom.itineraryId', 'clonedFrom.authorId'],
  activities: ['ownerId', 'itineraryId', 'dayId'],
  budget_entries: ['ownerId', 'itineraryId', 'dayId'],
  transport_costs: ['ownerId', 'itineraryId', 'dayId'],
  itinerary_bookings: ['ownerId', 'itineraryId', 'dayId', 'bookingId'],
  notifications: ['userId'],
};

const HEX_ID = /^[0-9a-f]{24}$/i;

/**
 * Returns the converted copy of `value` at the remaining path parts, and how
 * many strings were converted. Arrays are walked element by element.
 */
function convertAt(value, parts, ObjectId) {
  if (Array.isArray(value)) {
    let count = 0;
    const next = value.map((item) => {
      const result = convertAt(item, parts, ObjectId);
      count += result.count;
      return result.value;
    });
    return { value: next, count };
  }
  if (parts.length === 0) {
    return typeof value === 'string' && HEX_ID.test(value)
      ? { value: new ObjectId(value), count: 1 }
      : { value, count: 0 };
  }
  if (value === null || typeof value !== 'object') return { value, count: 0 };
  const [head, ...rest] = parts;
  if (!(head in value)) return { value, count: 0 };
  const inner = convertAt(value[head], rest, ObjectId);
  return inner.count === 0
    ? { value, count: 0 }
    : { value: { ...value, [head]: inner.value }, count: inner.count };
}

/** The $set needed for one document, or null if nothing to change. */
function fixesFor(doc, fieldPaths, ObjectId) {
  const set = {};
  let count = 0;
  for (const fieldPath of fieldPaths) {
    const [top, ...rest] = fieldPath.split('.');
    const current = top in set ? set[top] : doc[top];
    const result = convertAt(current, rest, ObjectId);
    if (result.count > 0) {
      set[top] = result.value;
      count += result.count;
    }
  }
  return count > 0 ? { set, count } : null;
}

/** Scans (and with apply, repairs) every listed collection of `db`. */
async function run(db, { apply, ObjectId, log = () => {} }) {
  const summary = {};
  for (const [collection, fieldPaths] of Object.entries(ID_FIELDS)) {
    const col = db.collection(collection);
    const filter = { $or: fieldPaths.map((p) => ({ [p]: { $type: 'string' } })) };
    let documents = 0;
    let values = 0;
    for await (const doc of col.find(filter)) {
      const fix = fixesFor(doc, fieldPaths, ObjectId);
      if (!fix) continue;
      documents += 1;
      values += fix.count;
      if (apply) await col.updateOne({ _id: doc._id }, { $set: fix.set });
    }
    if (documents > 0) {
      summary[collection] = { documents, values };
      log(`${collection}: ${values} id(s) in ${documents} document(s)`);
    }
  }
  return summary;
}

async function main() {
  const mongoose = require('mongoose');
  const dotenv = require('dotenv');
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) throw new Error('Missing backend/.env');
  dotenv.config({ path: envPath, quiet: true });
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI missing in backend/.env');
  const apply = process.argv.includes('--apply');

  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
  try {
    const summary = await run(mongoose.connection.db, {
      apply,
      ObjectId: mongoose.Types.ObjectId,
      log: console.log,
    });
    if (Object.keys(summary).length === 0) {
      console.log('Nothing to fix: no id is stored as a string.');
    } else if (!apply) {
      console.log('Report only. Run again with --apply to change the data.');
    } else {
      console.log('Done.');
    }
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

module.exports = { ID_FIELDS, fixesFor, run };
