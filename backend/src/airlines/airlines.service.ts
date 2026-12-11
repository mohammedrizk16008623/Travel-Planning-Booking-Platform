import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, mongo } from 'mongoose';
import { detectImageType } from '../itineraries/storage/image-signature';
import type { UploadedImageFile } from '../itineraries/storage/uploaded-image-file';
import { CreateAirlineDto } from './dto/create-airline.dto';
import { UpdateAirlineDto } from './dto/update-airline.dto';
import type { UpdateBaggagePolicyDto } from './dto/update-baggage-policy.dto';
import type { UpdateCancellationPolicyDto } from './dto/update-cancellation-policy.dto';
import { Airline } from './schemas/airline.schema';
import type { AirlineDocument } from './schemas/airline.schema';
import { AirlineLogoStorageService } from './storage/airline-logo-storage.service';

const LOGO_URL_PREFIX = '/api/airlines/logos/';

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
        logoUrl: fileName ? `${LOGO_URL_PREFIX}${fileName}` : null,
      });
    } catch (error) {
      if (fileName) await this.logos.remove(fileName);
      throw this.toWriteError(error);
    }

    return this.toProfile(airline);
  }

  async getById(id: string) {
    return this.toProfile(await this.requireAirline(id));
  }

  /**
   * GET /api/airlines/mine (FLT-01, FLT-08, FLT-09): the moderator's own
   * airline with its baggage and cancellation policies, so the moderator
   * pages know which airline they manage.
   */
  async getMine(moderatorId: string) {
    const airlines = await this.airlines.find({ moderatorId }).limit(2).exec();
    if (airlines.length !== 1) {
      throw new NotFoundException('No airline is assigned to your account');
    }
    const airline = airlines[0];
    const tiers = airline.cancellationPolicy?.tiers ?? [];
    return {
      ...this.toProfile(airline),
      baggagePolicy: airline.baggagePolicy
        ? {
            extraBagPrice: airline.baggagePolicy.extraBagPrice,
            maxExtraBagsPerPassenger:
              airline.baggagePolicy.maxExtraBagsPerPassenger,
          }
        : null,
      cancellationPolicy: airline.cancellationPolicy
        ? {
            tiers: [...tiers]
              .sort((a, b) => b.daysBeforeDeparture - a.daysBeforeDeparture)
              .map(({ daysBeforeDeparture, refundPercentage }) => ({
                daysBeforeDeparture,
                refundPercentage,
              })),
          }
        : null,
    };
  }

  async update(
    id: string,
    moderatorId: string,
    dto: UpdateAirlineDto,
    logo?: UploadedImageFile,
  ) {
    const airline = await this.requireAirline(id);
    this.requireAssignedModerator(airline, moderatorId);

    const changes: Partial<Airline> = {};
    if (dto.name !== undefined) changes.name = dto.name;
    if (dto.code !== undefined) changes.code = dto.code;
    if (!logo && Object.keys(changes).length === 0) {
      throw new BadRequestException('Provide a name, code, or logo to update');
    }

    const fileName = logo ? await this.saveLogo(logo) : undefined;
    const previousLogoUrl = airline.logoUrl ?? null;
    if (fileName) changes.logoUrl = `${LOGO_URL_PREFIX}${fileName}`;

    let updated: AirlineDocument | null;
    try {
      // Match assignment at write time and only replace the logo we read.
      updated = await this.airlines
        .findOneAndUpdate(
          {
            _id: id,
            moderatorId,
            ...(fileName && { logoUrl: previousLogoUrl }),
          },
          { $set: changes },
          { returnDocument: 'after', runValidators: true },
        )
        .exec();
    } catch (error) {
      if (fileName) await this.logos.remove(fileName);
      throw this.toWriteError(error);
    }

    if (!updated) {
      if (fileName) await this.logos.remove(fileName);
      this.requireAssignedModerator(await this.requireAirline(id), moderatorId);
      throw new ConflictException('Airline changed during the update. Retry.');
    }

    if (fileName && previousLogoUrl?.startsWith(LOGO_URL_PREFIX)) {
      await this.logos.remove(previousLogoUrl.slice(LOGO_URL_PREFIX.length));
    }
    return this.toProfile(updated);
  }

  async updateBaggagePolicy(
    id: string,
    moderatorId: string,
    dto: UpdateBaggagePolicyDto,
  ): Promise<UpdateBaggagePolicyDto> {
    const policy = {
      extraBagPrice: dto.extraBagPrice,
      maxExtraBagsPerPassenger: dto.maxExtraBagsPerPassenger,
    };
    await this.updateOwnedPolicy(id, moderatorId, { baggagePolicy: policy });
    return policy;
  }

  async updateCancellationPolicy(
    id: string,
    moderatorId: string,
    dto: UpdateCancellationPolicyDto,
  ): Promise<UpdateCancellationPolicyDto> {
    const policy = {
      tiers: dto.tiers
        .map(({ daysBeforeDeparture, refundPercentage }) => ({
          daysBeforeDeparture,
          refundPercentage,
        }))
        .sort((a, b) => b.daysBeforeDeparture - a.daysBeforeDeparture),
    };
    await this.updateOwnedPolicy(id, moderatorId, {
      cancellationPolicy: policy,
    });
    return policy;
  }

  private async updateOwnedPolicy(
    id: string,
    moderatorId: string,
    changes: Partial<Pick<Airline, 'baggagePolicy' | 'cancellationPolicy'>>,
  ): Promise<void> {
    const updated = await this.airlines
      .findOneAndUpdate(
        { _id: id, moderatorId },
        { $set: changes },
        { returnDocument: 'after', runValidators: true },
      )
      .exec();

    if (!updated) {
      this.requireAssignedModerator(await this.requireAirline(id), moderatorId);
      throw new ConflictException('Airline changed during the update. Retry.');
    }
  }

  private async requireAirline(id: string): Promise<AirlineDocument> {
    const airline = await this.airlines.findById(id).exec();
    if (!airline) {
      throw new NotFoundException('Airline not found');
    }
    return airline;
  }

  private requireAssignedModerator(
    airline: AirlineDocument,
    moderatorId: string,
  ): void {
    if (!airline.moderatorId?.equals(moderatorId)) {
      throw new ForbiddenException('You can only edit your assigned airline');
    }
  }

  private toWriteError(error: unknown): unknown {
    if (error instanceof mongo.MongoServerError && error.code === 11000) {
      return new ConflictException('An airline with this code already exists');
    }
    return error;
  }

  private toProfile(airline: AirlineDocument) {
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
