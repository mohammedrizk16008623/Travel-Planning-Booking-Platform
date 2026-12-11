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
export function isStoredHotelPhotoName(fileName: string): boolean {
  return STORED_NAME_PATTERN.test(fileName);
}

/**
 * GEN-08 / HTL-01: hotel photos are "stored on the server and served by URL".
 *
 * Same approach as the activity and blog image storage: files are saved under
 * a random name (never the uploader's), and only names in that exact format
 * are ever read or deleted, which blocks path traversal. Where the bytes live
 * is decided by ImageFileStore (UPLOADS_STORAGE).
 */
@Injectable()
export class HotelPhotoStorageService {
  private readonly logger = new Logger(HotelPhotoStorageService.name);
  private readonly store: ImageFileStore;

  constructor(
    configService: ConfigService,
    @Optional() @InjectConnection() connection?: Connection,
  ) {
    this.store = createImageFileStore(
      'hotels',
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

  /** Opens a stored photo, or returns null if the name is invalid or missing. */
  async open(
    fileName: string,
  ): Promise<{ stream: Readable; mimeType: AllowedImageType } | null> {
    if (!isStoredHotelPhotoName(fileName)) {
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

  /** Best-effort delete; a file that fails to delete is only a leftover. */
  async remove(fileNames: string[]): Promise<void> {
    for (const fileName of fileNames) {
      if (!isStoredHotelPhotoName(fileName)) {
        continue;
      }
      try {
        await this.store.delete(fileName);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code ?? String(error);
        this.logger.warn(`Could not delete hotel photo ${fileName}: ${code}`);
      }
    }
  }
}
