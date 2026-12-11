/**
 * GEN-08: copies images already in the uploads folder into MongoDB, for
 * switching to UPLOADS_STORAGE=database (needed on Vercel).
 *
 * Reads backend/.env (MONGODB_URI, UPLOADS_DIR) and copies every file of
 * uploads/{activities,posts,airlines,hotels} into its GridFS bucket under the
 * same name, so existing records keep working. Files already in the database
 * are skipped, so it can be run again safely. Nothing is deleted.
 *
 * Run from backend/: node scripts/move-uploads-to-database.cjs
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const dotenv = require('dotenv');
const mongoose = require('mongoose');

const backendDir = path.join(__dirname, '..');
const envPath = path.join(backendDir, '.env');
if (!fs.existsSync(envPath)) throw new Error('Missing backend/.env');
dotenv.config({ path: envPath, quiet: true });
if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI missing in backend/.env');

const configured = process.env.UPLOADS_DIR;
const uploadsDir = !configured
  ? path.join(backendDir, 'uploads')
  : path.isAbsolute(configured) ? configured : path.resolve(backendDir, configured);

// Folder -> bucket, as in src/itineraries/storage/image-file-store.ts.
const KINDS = { activities: 'activity_images', posts: 'post_images', airlines: 'airline_logos', hotels: 'hotel_photos' };
const STORED_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$/;

async function main() {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 20000 });
  try {
    for (const [folder, bucketName] of Object.entries(KINDS)) {
      const dir = path.join(uploadsDir, folder);
      const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => STORED_NAME.test(n)) : [];
      const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName });
      let copied = 0;
      for (const name of names) {
        if (await bucket.find({ filename: name }).limit(1).hasNext()) continue;
        await pipeline(
          fs.createReadStream(path.join(dir, name)),
          bucket.openUploadStream(name, { metadata: { contentType: name.endsWith('.png') ? 'image/png' : 'image/jpeg' } }),
        );
        copied++;
      }
      console.log(`${folder}: ${names.length} file(s) in ${dir}, ${copied} copied to ${bucketName}`);
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(`${error.name}: ${error.message}`);
  process.exitCode = 1;
});
