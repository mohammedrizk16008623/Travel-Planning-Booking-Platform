import { MongoClient, ObjectId } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';

/** scripts/fix-string-object-ids.cjs against a real in-memory MongoDB. */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const repair = require('../scripts/fix-string-object-ids.cjs') as {
  ID_FIELDS: Record<string, string[]>;
  run(
    db: unknown,
    options: { apply: boolean; ObjectId: typeof ObjectId },
  ): Promise<Record<string, { documents: number; values: number }>>;
};

describe('fix-string-object-ids script', () => {
  let mongo: MongoMemoryServer;
  let client: MongoClient;
  const db = () => client.db('repair');

  const a = new ObjectId();
  const b = new ObjectId();

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    client = await MongoClient.connect(mongo.getUri());
  });

  afterAll(async () => {
    await client.close();
    await mongo.stop();
  });

  beforeEach(async () => {
    await db().dropDatabase();
    await db()
      .collection('flightbookings')
      .insertOne({
        _id: new ObjectId('aaaaaaaaaaaaaaaaaaaaaaaa'),
        userId: a.toHexString(),
        flightIds: [a.toHexString(), b],
        segments: [
          { flightId: a.toHexString(), airlineId: b, cabinClass: 'Economy' },
        ],
        pendingChange: null,
        note: a.toHexString(), // not an id field: left alone
      });
    await db()
      .collection('audit_logs')
      .insertMany([
        { adminId: b.toHexString(), action: 'X' },
        { adminId: b, action: 'Y' }, // already right
        { adminId: 'not-an-id', action: 'Z' }, // not a valid id: left alone
      ]);
  });

  it('report only: counts, changes nothing', async () => {
    const summary = await repair.run(db(), { apply: false, ObjectId });

    expect(summary).toEqual({
      flightbookings: { documents: 1, values: 3 },
      audit_logs: { documents: 1, values: 1 },
    });
    const booking = await db().collection('flightbookings').findOne({});
    expect(booking!.userId).toBe(a.toHexString());
  });

  it('--apply turns string ids into ObjectIds, also in arrays and sub-documents', async () => {
    await repair.run(db(), { apply: true, ObjectId });

    const booking = (await db().collection('flightbookings').findOne({}))!;
    expect(booking.userId).toEqual(a);
    expect(booking.flightIds).toEqual([a, b]);
    expect(booking.segments).toEqual([
      { flightId: a, airlineId: b, cabinClass: 'Economy' },
    ]);
    expect(booking.pendingChange).toBeNull();
    expect(booking.note).toBe(a.toHexString());

    expect(
      await db().collection('audit_logs').countDocuments({ adminId: b }),
    ).toBe(2);
    expect(
      await db()
        .collection('audit_logs')
        .countDocuments({ adminId: 'not-an-id' }),
    ).toBe(1);

    // Running again finds nothing.
    await expect(repair.run(db(), { apply: true, ObjectId })).resolves.toEqual(
      {},
    );
  });
});
