import {
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  StreamableFile,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Connection } from 'mongoose';

import {
  createImageFileStore,
  ImageFileStore,
} from '../../itineraries/storage/image-file-store';
import { IMAGE_EXTENSIONS } from '../../itineraries/storage/image-signature';
import type { AllowedImageType } from '../../itineraries/storage/image-signature';

const LOGO_FILE_NAME =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$/;

/**
 * FLT-01: airline logos. Where the bytes live (the uploads folder, or
 * MongoDB when UPLOADS_STORAGE=database) is decided by ImageFileStore.
 */
@Injectable()
export class AirlineLogoStorageService {
  private readonly logger = new Logger(AirlineLogoStorageService.name);
  private readonly store: ImageFileStore;

  constructor(
    configService: ConfigService,
    @Optional() @InjectConnection() connection?: Connection,
  ) {
    this.store = createImageFileStore(
      'airlines',
      configService,
      connection,
      this.logger,
    );
  }

  async save(buffer: Buffer, mimeType: AllowedImageType): Promise<string> {
    const fileName = `${randomUUID()}.${IMAGE_EXTENSIONS[mimeType]}`;
    await this.store.write(fileName, buffer, mimeType);
    return fileName;
  }

  async remove(fileName: string): Promise<void> {
    if (!LOGO_FILE_NAME.test(fileName)) return;
    try {
      await this.store.delete(fileName);
    } catch {
      this.logger.warn(`Could not remove unused airline logo ${fileName}`);
    }
  }

  async get(fileName: string): Promise<StreamableFile> {
    if (!LOGO_FILE_NAME.test(fileName)) {
      throw new NotFoundException('Airline logo not found');
    }
    const stream = await this.store.read(fileName);
    if (!stream) {
      throw new NotFoundException('Airline logo not found');
    }
    return new StreamableFile(stream, {
      type: fileName.endsWith('.png') ? 'image/png' : 'image/jpeg',
    });
  }
}
