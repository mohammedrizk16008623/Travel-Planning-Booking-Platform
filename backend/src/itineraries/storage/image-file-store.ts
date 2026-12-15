import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { constants, createReadStream } from 'node:fs';
import { copyFile, mkdir, stat, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Connection, mongo } from 'mongoose';

/**
 * GEN-08: where uploaded images (activity images, post images, airline logos,
 * hotel photos) are kept. The four storage services decide the file names
 * and the rules; this only stores and returns bytes.
 *
 * - "disk" (default): files under UPLOADS_DIR, one folder per kind.
 * - "database": MongoDB GridFS, one bucket per kind, so every backend
 *   instance sees the same files. Serverless hosting such as Vercel keeps no
 *   files between requests, so it is used there automatically.
 *
 * UPLOADS_STORAGE=database|disk overrides the choice.
 */
export interface ImageFileStore {
  write(fileName: string, buffer: Buffer, mimeType: string): Promise<void>;
  /** A stream of the file, or null if it does not exist. */
  read(fileName: string): Promise<Readable | null>;
  /** Copies a file under a new name; false if the source does not exist. */
  copy(fileName: string, copyName: string): Promise<boolean>;
  /** Deletes a file; a missing file is not an error. */
  delete(fileName: string): Promise<void>;
}

export type ImageKind = 'activities' | 'posts' | 'airlines' | 'hotels';

const BUCKETS: Record<ImageKind, string> = {
  activities: 'activity_images',
  posts: 'post_images',
  airlines: 'airline_logos',
  hotels: 'hotel_photos',
};

/** True when uploads should go to the database (see ImageFileStore). */
export function usesDatabaseStorage(configService: ConfigService): boolean {
  const setting = configService.get<string>('UPLOADS_STORAGE');
  if (setting === 'database') return true;
  if (setting === 'disk') return false;
  return Boolean(process.env.VERCEL);
}

/** Picks the store for one kind of image. */
export function createImageFileStore(
  kind: ImageKind,
  configService: ConfigService,
  connection: Connection | undefined,
  logger: Logger,
): ImageFileStore {
  const setting = configService.get<string>('UPLOADS_STORAGE');
  if (setting && setting !== 'database' && setting !== 'disk') {
    // The value is not repeated: a connection string pasted on the wrong line
    // of .env would end up in the log.
    logger.warn(
      'UPLOADS_STORAGE must be "database" or "disk". It is set to something else, so images are kept on disk.',
    );
  }
  if (usesDatabaseStorage(configService)) {
    if (!connection) {
      throw new Error('UPLOADS_STORAGE=database needs a MongoDB connection');
    }
    return new GridFsImageFileStore(connection, BUCKETS[kind], logger);
  }
  return new DiskImageFileStore(uploadsDirectory(configService, kind));
}

/**
 * UPLOADS_DIR (absolute, or relative to backend/), default backend/uploads.
 * backend/ is three levels up from both src/itineraries/storage and
 * dist/itineraries/storage, whichever folder the server is started from.
 */
function uploadsDirectory(
  configService: ConfigService,
  kind: ImageKind,
): string {
  const backendRoot = resolve(__dirname, '..', '..', '..');
  const configured = configService.get<string>('UPLOADS_DIR');
  const base = !configured
    ? join(backendRoot, 'uploads')
    : isAbsolute(configured)
      ? configured
      : resolve(backendRoot, configured);
  return join(base, kind);
}

const isMissing = (error: unknown) =>
  (error as NodeJS.ErrnoException).code === 'ENOENT';

class DiskImageFileStore implements ImageFileStore {
  constructor(private readonly directory: string) {}

  async write(fileName: string, buffer: Buffer): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    await writeFile(join(this.directory, fileName), buffer, { flag: 'wx' });
  }

  async read(fileName: string): Promise<Readable | null> {
    const path = join(this.directory, fileName);
    try {
      if (!(await stat(path)).isFile()) return null;
    } catch {
      return null;
    }
    return createReadStream(path);
  }

  async copy(fileName: string, copyName: string): Promise<boolean> {
    try {
      await copyFile(
        join(this.directory, fileName),
        join(this.directory, copyName),
        constants.COPYFILE_EXCL,
      );
      return true;
    } catch (error) {
      if (isMissing(error)) return false;
      throw error;
    }
  }

  async delete(fileName: string): Promise<void> {
    try {
      await unlink(join(this.directory, fileName));
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }
}

class GridFsImageFileStore implements ImageFileStore {
  constructor(
    private readonly connection: Connection,
    private readonly bucketName: string,
    private readonly logger: Logger,
  ) {}

  private bucket(): mongo.GridFSBucket {
    if (!this.connection.db) throw new Error('MongoDB is not connected');
    return new mongo.GridFSBucket(this.connection.db, {
      bucketName: this.bucketName,
    });
  }

  private async find(fileName: string) {
    const [file] = await this.bucket()
      .find({ filename: fileName })
      .limit(1)
      .toArray();
    return file ?? null;
  }

  async write(
    fileName: string,
    buffer: Buffer,
    mimeType: string,
  ): Promise<void> {
    if (await this.find(fileName)) {
      throw new Error(`Image ${fileName} already exists`);
    }
    await pipeline(
      Readable.from([buffer]),
      this.bucket().openUploadStream(fileName, {
        metadata: { contentType: mimeType },
      }),
    );
  }

  async read(fileName: string): Promise<Readable | null> {
    const file = await this.find(fileName);
    return file ? this.bucket().openDownloadStream(file._id) : null;
  }

  async copy(fileName: string, copyName: string): Promise<boolean> {
    const file = await this.find(fileName);
    if (!file) return false;
    const bucket = this.bucket();
    await pipeline(
      bucket.openDownloadStream(file._id),
      bucket.openUploadStream(copyName, { metadata: file.metadata }),
    );
    return true;
  }

  async delete(fileName: string): Promise<void> {
    const bucket = this.bucket();
    const files = await bucket.find({ filename: fileName }).toArray();
    for (const file of files) {
      try {
        await bucket.delete(file._id);
      } catch (error) {
        // Already gone (deleted by another request): nothing to do.
        this.logger.debug?.(`GridFS delete of ${fileName}: ${String(error)}`);
      }
    }
  }
}
