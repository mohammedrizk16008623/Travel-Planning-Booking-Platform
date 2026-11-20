import {
  Injectable,
  Logger,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { mkdir, open, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { IMAGE_EXTENSIONS } from '../../itineraries/storage/image-signature';
import type { AllowedImageType } from '../../itineraries/storage/image-signature';

const LOGO_FILE_NAME =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$/;

@Injectable()
export class AirlineLogoStorageService {
  private readonly logger = new Logger(AirlineLogoStorageService.name);
  private readonly directory: string;

  constructor(configService: ConfigService) {
    const backendRoot = resolve(__dirname, '..', '..', '..');
    const uploadsDir = configService.get<string>('UPLOADS_DIR') || 'uploads';
    this.directory = resolve(backendRoot, uploadsDir, 'airlines');
  }

  async save(buffer: Buffer, mimeType: AllowedImageType): Promise<string> {
    await mkdir(this.directory, { recursive: true });
    const fileName = `${randomUUID()}.${IMAGE_EXTENSIONS[mimeType]}`;
    await writeFile(join(this.directory, fileName), buffer, { flag: 'wx' });
    return fileName;
  }

  async remove(fileName: string): Promise<void> {
    if (!LOGO_FILE_NAME.test(fileName)) return;
    try {
      await unlink(join(this.directory, fileName));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(`Could not remove unused airline logo ${fileName}`);
      }
    }
  }

  async get(fileName: string): Promise<StreamableFile> {
    if (!LOGO_FILE_NAME.test(fileName)) {
      throw new NotFoundException('Airline logo not found');
    }

    try {
      const file = await open(join(this.directory, fileName), 'r');
      return new StreamableFile(file.createReadStream(), {
        type: fileName.endsWith('.png') ? 'image/png' : 'image/jpeg',
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new NotFoundException('Airline logo not found');
      }
      throw error;
    }
  }
}
