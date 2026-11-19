
require('dotenv').config();

const dns = require('node:dns');
const mongoose = require('mongoose');

dns.setServers(['8.8.8.8']);

const INDEX_NAME = 'unique_active_payment_per_booking';

const activeStatuses = [
  'pending',
  'processing',
  'reconciliation_required',
  'reconciling',
];

async function main() {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is not configured');
  }

  await mongoose.connect(process.env.MONGODB_URI);

  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('MongoDB connection unavailable');
  }

  const collection = db.collection('payments');
  const indexes = await collection.indexes();

  const existing = indexes.find(
    (index) => index.name === INDEX_NAME,
  );

  const existingStatuses =
    existing?.partialFilterExpression?.status?.$in ?? [];

  const needsMigration =
    existing &&
    (
      !existing.unique ||
      JSON.stringify(existingStatuses) !==
        JSON.stringify(activeStatuses)
    );

  if (needsMigration) {
    const count = await collection.countDocuments();

    if (count !== 0) {
      throw new Error(
        'Migration stopped: payments collection is not empty',
      );
    }

    console.log('Replacing outdated active-payment index...');
    await collection.dropIndex(INDEX_NAME);
  }

  await collection.createIndex(
    { bookingType: 1, bookingId: 1 },
    { name: 'booking_lookup' },
  );

  await collection.createIndex(
    { bookingType: 1, bookingId: 1 },
    {
      unique: true,
      partialFilterExpression: {
        status: { $in: activeStatuses },
      },
      name: INDEX_NAME,
    },
  );

  await collection.createIndex(
    { stripePaymentIntentId: 1 },
    {
      unique: true,
      sparse: true,
      name: 'stripePaymentIntentId_1',
    },
  );



const webhookCollection = db.collection('stripe_webhook_events');

await webhookCollection.createIndex(
  { stripeEventId: 1 },
  {
    unique: true,
    name: 'stripeEventId_1',
  },
);

console.log(
  'Webhook event indexes:',
  JSON.stringify(
    (await webhookCollection.indexes()).map((index) => ({
      name: index.name,
      key: index.key,
      unique: index.unique ?? false,
    })),
    null,
    2,
  ),
);

  const updatedIndexes = await collection.indexes();

  console.log(
    JSON.stringify(
      updatedIndexes.map((index) => ({
        name: index.name,
        unique: index.unique ?? false,
        partialFilterExpression:
          index.partialFilterExpression ?? null,
      })),
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error('FAILED:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
