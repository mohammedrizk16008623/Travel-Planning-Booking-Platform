import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { Connection } from 'mongoose';

import {
  createImageFileStore,
  ImageFileStore,
} from '../../itineraries/storage/image-file-store';
import {
  AllowedImageType,
  IMAGE_EXTENSIONS,
} from '../../itineraries/storage/image-signature';

/** Server-generated names only: a UUID plus .jpg/.png. */
const STORED_NAME_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$/;

/** True only for names this service could have generated. */
export function isStoredImageName(fileName: string): boolean {
  return STORED_NAME_PATTERN.test(fileName);
}

/**
 * GEN-08 / BLG-10: post images are "stored on the server and served by URL".
 *
 * Same rules as activity images (and the same UPLOADS_DIR / UPLOADS_STORAGE
 * settings), kept apart as `posts`:
 * - files are saved under a random name, never the uploader's file name;
 * - only names in that exact format are ever read or deleted, which blocks
 *   path traversal ("../../main.ts" can never reach the file system).
 */
@Injectable()
export class PostImageStorageService {
  private readonly logger = new Logger(PostImageStorageService.name);
  private readonly store: ImageFileStore;

  constructor(
    configService: ConfigService,
    @Optional() @InjectConnection() connection?: Connection,
  ) {
    this.store = createImageFileStore(
      'posts',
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

  /** Opens a stored image, or null for an unsafe name or a missing file. */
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
   * Best-effort delete, used after the database change is done: a file that
   * fails to delete is only an unreachable leftover, never a broken image.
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
