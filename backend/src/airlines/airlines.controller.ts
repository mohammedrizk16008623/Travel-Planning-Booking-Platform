import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { UploadedImageFile } from '../itineraries/storage/uploaded-image-file';
import { UserRole } from '../users/schemas/user.schema';
import { AirlinesService } from './airlines.service';
import { CreateAirlineDto } from './dto/create-airline.dto';
import { AirlineLogoStorageService } from './storage/airline-logo-storage.service';

const MAX_LOGO_BYTES = 5 * 1024 * 1024;

@ApiTags('Airlines')
@Controller('api/airlines')
export class AirlinesController {
  constructor(
    private readonly airlines: AirlinesService,
    private readonly logos: AirlineLogoStorageService,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @UseInterceptors(
    FileInterceptor('logo', {
      limits: { fileSize: MAX_LOGO_BYTES, files: 1 },
    }),
  )
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Create an airline profile (Admin, FLT-01)',
    description:
      'Submit multipart form data to upload one optional JPG or PNG logo (up to 5 MB). JSON with name and code is also accepted when no logo is provided.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['name', 'code'],
      properties: {
        name: { type: 'string', example: 'EgyptAir' },
        code: { type: 'string', example: 'MS' },
        logo: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiCreatedResponse({ description: 'The created airline profile' })
  @ApiBadRequestResponse({ description: 'Invalid airline profile or logo' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Administrator role required' })
  @ApiConflictResponse({ description: 'Airline code already exists' })
  @ApiPayloadTooLargeResponse({ description: 'Logo is larger than 5 MB' })
  create(
    @Body() dto: CreateAirlineDto,
    @UploadedFile() logo: UploadedImageFile | undefined,
  ) {
    return this.airlines.create(dto, logo);
  }

  @Get('logos/:fileName')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ summary: 'Serve an uploaded airline logo (GEN-08)' })
  @ApiProduces('image/jpeg', 'image/png')
  @ApiNotFoundResponse({ description: 'Airline logo not found' })
  getLogo(@Param('fileName') fileName: string) {
    return this.logos.get(fileName);
  }
}
