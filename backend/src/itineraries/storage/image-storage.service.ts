import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { constants, createReadStream, ReadStream } from 'node:fs';
import { copyFile, mkdir, stat, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';

import { AllowedImageType, IMAGE_EXTENSIONS } from './image-signature';

/** Server-generated names only: a UUID plus .jpg/.png. */
const STORED_NAME_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$/;

/**
 * GEN-08: images are "stored on the server and served by URL".
 *
 * All file access in this module goes through this class, so moving to cloud
 * storage at deployment only means replacing this one class.
 *
 * Files are saved under a random name, never the uploader's file name, and
 * only names in that exact format are ever read or deleted. That blocks path
 * traversal (a name like "../../main.ts" can never reach the file system).
 */
@Injectable()
export class ImageStorageService {
  private readonly logger = new Logger(ImageStorageService.name);
  private readonly directory: string;

  constructor(configService: ConfigService) {
    // backend/ is three levels up from both src/itineraries/storage and
    // dist/itineraries/storage, so the default is always backend/uploads
    // (git-ignored) whichever folder the server is started from.
    const backendRoot = resolve(__dirname, '..', '..', '..');
    const configured = configService.get<string>('UPLOADS_DIR');
    const base = !configured
      ? join(backendRoot, 'uploads')
      : isAbsolute(configured)
        ? configured
        : resolve(backendRoot, configured);
    this.directory = join(base, 'activities');
  }

  /** Saves the bytes under a new random name and returns that name. */
  async save(buffer: Buffer, mimeType: AllowedImageType): Promise<string> {
    await mkdir(this.directory, { recursive: true });
    const fileName = `${randomUUID()}.${IMAGE_EXTENSIONS[mimeType]}`;
    await writeFile(join(this.directory, fileName), buffer, { flag: 'wx' });
    return fileName;
  }

  /**
   * ITN-21: copies a stored image under a new random name, so a cloned
   * itinerary does not share files with the original (deleting the
   * original's activity must not break the clone's images).
   * Returns null if the name is not server-generated or the file is missing.
   */
  async duplicate(fileName: string): Promise<string | null> {
    if (!STORED_NAME_PATTERN.test(fileName)) {
      return null;
    }
    const extension = fileName.slice(fileName.lastIndexOf('.'));
    const copyName = `${randomUUID()}${extension}`;
    try {
      await copyFile(
        join(this.directory, fileName),
        join(this.directory, copyName),
        constants.COPYFILE_EXCL,
      );
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        return null;
      }
      throw error;
    }
    return copyName;
  }

  /**
   * Opens a stored image for reading, or returns null if the name is not a
   * server-generated one or the file does not exist.
   */
  async open(
    fileName: string,
  ): Promise<{ stream: ReadStream; mimeType: AllowedImageType } | null> {
    if (!STORED_NAME_PATTERN.test(fileName)) {
      return null;
    }
    const path = join(this.directory, fileName);
    try {
      const info = await stat(path);
      if (!info.isFile()) {
        return null;
      }
    } catch {
      return null;
    }
    return {
      stream: createReadStream(path),
      mimeType: fileName.endsWith('.png') ? 'image/png' : 'image/jpeg',
    };
  }

  /**
   * Best-effort delete. Used after the database change is committed: a file
   * that fails to delete is only an unreachable leftover, never a broken
   * reference.
   */
  async remove(fileNames: string[]): Promise<void> {
    for (const fileName of fileNames) {
      if (!STORED_NAME_PATTERN.test(fileName)) {
        continue;
      }
      try {
        await unlink(join(this.directory, fileName));
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'ENOENT') {
          this.logger.warn(`Could not delete image ${fileName}: ${code}`);
        }
      }
    }
  }
}
