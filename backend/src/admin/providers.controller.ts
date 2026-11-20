import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UserRole } from '../users/schemas/user.schema';
import { ProviderIdParam } from './dto/provider-params.dto';
import { ProvidersService } from './providers.service';

/** ACC-15: deactivate and reactivate a hotel or an airline. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('api/admin')
export class ProvidersController {
  constructor(private readonly providers: ProvidersService) {}

  @Patch('hotels/:id/deactivate')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Deactivate a hotel (ACC-15)' })
  deactivateHotel(
    @Param() { id }: ProviderIdParam,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.providers.setActive('hotel', id, false, request.user!.userId);
  }

  @Patch('hotels/:id/reactivate')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Reactivate a hotel (ACC-15)' })
  reactivateHotel(
    @Param() { id }: ProviderIdParam,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.providers.setActive('hotel', id, true, request.user!.userId);
  }

  @Patch('airlines/:id/deactivate')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Deactivate an airline (ACC-15)' })
  deactivateAirline(
    @Param() { id }: ProviderIdParam,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.providers.setActive('airline', id, false, request.user!.userId);
  }

  @Patch('airlines/:id/reactivate')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Reactivate an airline (ACC-15)' })
  reactivateAirline(
    @Param() { id }: ProviderIdParam,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.providers.setActive('airline', id, true, request.user!.userId);
  }
}
