import { ConfigService } from '@nestjs/config';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, createConnection } from 'mongoose';
import { Readable } from 'node:stream';

import { AirlineLogoStorageService } from '../../airlines/storage/airline-logo-storage.service';
import { PostImageStorageService } from '../../blog/storage/post-image-storage.service';
import { HotelPhotoStorageService } from '../../hotels/storage/hotel-photo-storage.service';
import { JPG_HEADER, PNG_HEADER } from '../testing/image-fixtures';
import { usesDatabaseStorage } from './image-file-store';
import { ImageStorageService } from './image-storage.service';

const config = (values: Record<string, string | undefined>) =>
  ({ get: (key: string) => values[key] }) as unknown as ConfigService;

async function bytesOf(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks);
}

describe('usesDatabaseStorage (GEN-08: where uploads are kept)', () => {
  const vercel = process.env.VERCEL;
  afterEach(() => {
    if (vercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = vercel;
  });

  it('defaults to the uploads folder', () => {
    delete process.env.VERCEL;
    expect(usesDatabaseStorage(config({}))).toBe(false);
  });

  it('uses the database on Vercel, where no files survive between requests', () => {
    process.env.VERCEL = '1';
    expect(usesDatabaseStorage(config({}))).toBe(true);
  });

  it('follows UPLOADS_STORAGE when it is set', () => {
    process.env.VERCEL = '1';
    expect(usesDatabaseStorage(config({ UPLOADS_STORAGE: 'disk' }))).toBe(
      false,
    );
    delete process.env.VERCEL;
    expect(usesDatabaseStorage(config({ UPLOADS_STORAGE: 'database' }))).toBe(
      true,
    );
  });
});

describe('Image storage in MongoDB (UPLOADS_STORAGE=database)', () => {
  let mongo: MongoMemoryServer;
  let connection: Connection;
  const database = config({ UPLOADS_STORAGE: 'database' });

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    connection = await createConnection(mongo.getUri()).asPromise();
  });

  afterAll(async () => {
    await connection.close();
    await mongo.stop();
  });

  it('saves an activity image, reads it back, copies it and deletes it', async () => {
    const storage = new ImageStorageService(database, connection);
    const bytes = Buffer.concat([PNG_HEADER, Buffer.from('pixels')]);
    const name = await storage.save(bytes, 'image/png');
    expect(name).toMatch(/^[0-9a-f-]{36}\.png$/);

    const opened = await storage.open(name);
    expect(opened?.mimeType).toBe('image/png');
    expect(await bytesOf(opened!.stream)).toEqual(bytes);

    // ITN-21: a clone gets its own copy.
    const copy = await storage.duplicate(name);
    expect(copy).not.toBeNull();
    expect(copy).not.toBe(name);
    expect(await bytesOf((await storage.open(copy!))!.stream)).toEqual(bytes);

    await storage.remove([name]);
    expect(await storage.open(name)).toBeNull();
    expect(await storage.open(copy!)).not.toBeNull();
  });

  it('never reads unsafe or unknown names', async () => {
    const storage = new ImageStorageService(database, connection);
    expect(await storage.open('../../main.ts')).toBeNull();
    expect(
      await storage.open('00000000-0000-0000-0000-000000000000.jpg'),
    ).toBeNull();
    expect(
      await storage.duplicate('00000000-0000-0000-0000-000000000000.jpg'),
    ).toBeNull();
  });

  it('keeps each kind of image in its own bucket', async () => {
    const posts = new PostImageStorageService(database, connection);
    const hotels = new HotelPhotoStorageService(database, connection);
    const logos = new AirlineLogoStorageService(database, connection);
    const bytes = Buffer.concat([JPG_HEADER, Buffer.from('jpeg')]);

    const postImage = await posts.save(bytes, 'image/jpeg');
    expect(await hotels.open(postImage)).toBeNull();
    expect(await bytesOf((await posts.open(postImage))!.stream)).toEqual(bytes);

    const photo = await hotels.save(bytes, 'image/jpeg');
    expect(await bytesOf((await hotels.open(photo))!.stream)).toEqual(bytes);
    await hotels.remove([photo]);
    expect(await hotels.open(photo)).toBeNull();

    const logo = await logos.save(bytes, 'image/jpeg');
    const file = await logos.get(logo);
    expect(await bytesOf(file.getStream())).toEqual(bytes);
    await logos.remove(logo);
    await expect(logos.get(logo)).rejects.toThrow('Airline logo not found');

    const buckets = (await connection.db!.listCollections().toArray()).map(
      (c) => c.name,
    );
    expect(buckets).toEqual(
      expect.arrayContaining([
        'post_images.files',
        'hotel_photos.files',
        'airline_logos.files',
      ]),
    );
  });
});
