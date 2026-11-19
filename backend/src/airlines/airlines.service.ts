import {
  BadRequestException,
  ConflictException,
  Injectable,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, mongo } from 'mongoose';
import { detectImageType } from '../itineraries/storage/image-signature';
import type { UploadedImageFile } from '../itineraries/storage/uploaded-image-file';
import { CreateAirlineDto } from './dto/create-airline.dto';
import { Airline } from './schemas/airline.schema';
import type { AirlineDocument } from './schemas/airline.schema';
import { AirlineLogoStorageService } from './storage/airline-logo-storage.service';

@Injectable()
export class AirlinesService implements OnModuleInit {
  constructor(
    @InjectModel(Airline.name) private readonly airlines: Model<Airline>,
    private readonly logos: AirlineLogoStorageService,
  ) {}

  async onModuleInit(): Promise<void> {
    // Wait for the unique code index before accepting concurrent creates.
    await this.airlines.init();
  }

  async create(dto: CreateAirlineDto, logo?: UploadedImageFile) {
    const fileName = logo ? await this.saveLogo(logo) : undefined;
    let airline: AirlineDocument;
    try {
      airline = await this.airlines.create({
        name: dto.name,
        code: dto.code,
        logoUrl: fileName ? `/api/airlines/logos/${fileName}` : null,
      });
    } catch (error) {
      if (fileName) await this.logos.remove(fileName);
      if (error instanceof mongo.MongoServerError && error.code === 11000) {
        throw new ConflictException('An airline with this code already exists');
      }
      throw error;
    }

    return {
      id: airline._id.toString(),
      name: airline.name,
      code: airline.code,
      logoUrl: airline.logoUrl,
      isActive: airline.isActive,
    };
  }

  private async saveLogo(logo: UploadedImageFile): Promise<string> {
    const mimeType = detectImageType(logo.buffer);
    if (!mimeType) {
      throw new BadRequestException('Airline logo must be a JPG or PNG image');
    }
    return this.logos.save(logo.buffer, mimeType);
  }
}
