import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { Connection } from 'mongoose';

import { createImageFileStore, ImageFileStore } from './image-file-store';
import { AllowedImageType, IMAGE_EXTENSIONS } from './image-signature';

/** Server-generated names only: a UUID plus .jpg/.png. */
const STORED_NAME_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$/;

/**
 * GEN-08: images are "stored on the server and served by URL".
 *
 * All file access in this module goes through this class. Where the bytes
 * live (the uploads folder, or MongoDB when UPLOADS_STORAGE=database) is
 * decided by ImageFileStore.
 *
 * Files are saved under a random name, never the uploader's file name, and
 * only names in that exact format are ever read or deleted. That blocks path
 * traversal (a name like "../../main.ts" can never reach the file system).
 */
@Injectable()
export class ImageStorageService {
  private readonly logger = new Logger(ImageStorageService.name);
  private readonly store: ImageFileStore;

  constructor(
    configService: ConfigService,
    @Optional() @InjectConnection() connection?: Connection,
  ) {
    this.store = createImageFileStore(
      'activities',
      configService,
      connection,
      this.logger,
    );
  }

  /** Saves the bytes under a new random name and returns that name. */
  async save(buffer: Buffer, mimeType: AllowedImageType): Promise<string> {
    const fileName = `${randomUUID()}.${IMAGE_EXTENSIONS[mimeType]}`;
    await this.store.write(fileName, buffer, mimeType);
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
    return (await this.store.copy(fileName, copyName)) ? copyName : null;
  }

  /**
   * Opens a stored image for reading, or returns null if the name is not a
   * server-generated one or the file does not exist.
   */
  async open(
    fileName: string,
  ): Promise<{ stream: Readable; mimeType: AllowedImageType } | null> {
    if (!STORED_NAME_PATTERN.test(fileName)) {
      return null;
    }
    const stream = await this.store.read(fileName);
    if (!stream) {
      return null;
    }
    return {
      stream,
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
        await this.store.delete(fileName);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code ?? String(error);
        this.logger.warn(`Could not delete image ${fileName}: ${code}`);
      }
    }
  }
}
