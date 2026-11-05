import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { createReadStream, ReadStream } from 'node:fs';
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';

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
 * Same rules as activity images (and the same UPLOADS_DIR setting), in a
 * separate `posts` folder:
 * - files are saved under a random name, never the uploader's file name;
 * - only names in that exact format are ever read or deleted, which blocks
 *   path traversal ("../../main.ts" can never reach the file system).
 */
@Injectable()
export class PostImageStorageService {
  private readonly logger = new Logger(PostImageStorageService.name);
  private readonly directory: string;

  constructor(configService: ConfigService) {
    // backend/ is three levels up from both src/blog/storage and
    // dist/blog/storage, so the default is always backend/uploads
    // (git-ignored) whichever folder the server is started from.
    const backendRoot = resolve(__dirname, '..', '..', '..');
    const configured = configService.get<string>('UPLOADS_DIR');
    const base = !configured
      ? join(backendRoot, 'uploads')
      : isAbsolute(configured)
        ? configured
        : resolve(backendRoot, configured);
    this.directory = join(base, 'posts');
  }

  /** Saves the bytes under a new random name and returns that name. */
  async save(buffer: Buffer, mimeType: AllowedImageType): Promise<string> {
    await mkdir(this.directory, { recursive: true });
    const fileName = `${randomUUID()}.${IMAGE_EXTENSIONS[mimeType]}`;
    await writeFile(join(this.directory, fileName), buffer, { flag: 'wx' });
    return fileName;
  }

  /** Opens a stored image, or null for an unsafe name or a missing file. */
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
   * Best-effort delete, used after the database change is done: a file that
   * fails to delete is only an unreachable leftover, never a broken image.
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
