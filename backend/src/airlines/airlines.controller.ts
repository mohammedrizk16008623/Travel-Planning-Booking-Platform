import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UnauthorizedException,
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
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ParseObjectIdPipe } from '../itineraries/common/parse-object-id.pipe';
import type { UploadedImageFile } from '../itineraries/storage/uploaded-image-file';
import { UserRole } from '../users/schemas/user.schema';
import { AirlinesService } from './airlines.service';
import { CreateAirlineDto } from './dto/create-airline.dto';
import { UpdateAirlineDto } from './dto/update-airline.dto';
import { UpdateBaggagePolicyDto } from './dto/update-baggage-policy.dto';
import { UpdateCancellationPolicyDto } from './dto/update-cancellation-policy.dto';
import { AirlineLogoStorageService } from './storage/airline-logo-storage.service';

const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const logoUpload = () =>
  FileInterceptor('logo', { limits: { fileSize: MAX_LOGO_BYTES, files: 1 } });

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
  @UseInterceptors(logoUpload())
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

  // Before ':id', so "mine" is not read as an airline ID
  @Get('mine')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.AIRLINE_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary:
      'The assigned airline with its baggage and cancellation policies (Airline moderator, FLT-01, FLT-08, FLT-09)',
  })
  @ApiOkResponse({
    description: 'The airline profile; an unset policy is null',
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Airline moderator required' })
  @ApiNotFoundResponse({ description: 'No airline is assigned' })
  getMine(@Req() request: AuthenticatedRequest) {
    if (!request.user) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.airlines.getMine(request.user.userId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get an airline profile by ID (FLT-01)' })
  @ApiOkResponse({ description: 'The airline profile' })
  @ApiBadRequestResponse({ description: 'Invalid airline ID' })
  @ApiNotFoundResponse({ description: 'Airline not found' })
  getById(@Param('id', ParseObjectIdPipe) id: string) {
    return this.airlines.getById(id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.AIRLINE_MODERATOR)
  @UseInterceptors(logoUpload())
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Update an assigned airline profile (Airline moderator, FLT-01)',
    description:
      'Send at least one field. Use multipart form data to replace the logo with a JPG or PNG up to 5 MB. JSON is accepted for name and code changes.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string', example: 'EgyptAir' },
        code: { type: 'string', example: 'MS' },
        logo: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOkResponse({ description: 'The updated airline profile' })
  @ApiBadRequestResponse({ description: 'Invalid ID, profile fields, or logo' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Assigned airline moderator required' })
  @ApiNotFoundResponse({ description: 'Airline not found' })
  @ApiConflictResponse({
    description: 'Duplicate code or concurrent logo update',
  })
  @ApiPayloadTooLargeResponse({ description: 'Logo is larger than 5 MB' })
  update(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateAirlineDto,
    @Req() request: AuthenticatedRequest,
    @UploadedFile() logo: UploadedImageFile | undefined,
  ) {
    if (!request.user) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.airlines.update(id, request.user.userId, dto, logo);
  }

  @Put(':id/baggage-policy')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.AIRLINE_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Set the assigned airline’s extra baggage policy (FLT-04, FLT-08)',
    description:
      'Replaces the price and maximum extra bags per passenger. The cabin’s existing per-bag weight limit also applies to extra bags.',
  })
  @ApiOkResponse({ type: UpdateBaggagePolicyDto })
  @ApiBadRequestResponse({ description: 'Invalid airline ID or policy fields' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Assigned airline moderator required' })
  @ApiNotFoundResponse({ description: 'Airline not found' })
  @ApiConflictResponse({
    description: 'Airline assignment changed during the write',
  })
  updateBaggagePolicy(
    @Param('id', ParseObjectIdPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateBaggagePolicyDto,
  ) {
    if (!request.user) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.airlines.updateBaggagePolicy(id, request.user.userId, dto);
  }

  @Put(':id/cancellation-policy')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.AIRLINE_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Set the assigned airline’s cancellation tiers (FLT-09)',
    description:
      'Replaces the policy. The highest days-before-departure threshold that applies determines the refund. An empty list clears the policy.',
  })
  @ApiOkResponse({ type: UpdateCancellationPolicyDto })
  @ApiBadRequestResponse({
    description: 'Invalid airline ID or cancellation tiers',
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Assigned airline moderator required' })
  @ApiNotFoundResponse({ description: 'Airline not found' })
  @ApiConflictResponse({
    description: 'Airline assignment changed during the write',
  })
  updateCancellationPolicy(
    @Param('id', ParseObjectIdPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateCancellationPolicyDto,
  ) {
    if (!request.user) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.airlines.updateCancellationPolicy(id, request.user.userId, dto);
  }
}
