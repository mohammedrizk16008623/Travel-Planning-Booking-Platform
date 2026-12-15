import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiNotFoundResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UserRole } from '../users/schemas/user.schema';
import { ListProvidersQuery } from './dto/list-providers.dto';
import { PROVIDER_TYPES, ProviderParams } from './dto/provider-params.dto';
import { ProvidersService } from './providers.service';

/**
 * ACC-15: deactivate and reactivate a hotel or an airline. Separate from
 * suspending the moderator's account: a deactivated provider is hidden from
 * search and cannot be booked, its Confirmed bookings stay valid, and the
 * moderator and affected travellers get an in-app notification.
 */
@ApiTags('Providers')
@ApiCookieAuth('access_token')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('api/admin/providers')
export class ProvidersController {
  constructor(private readonly providers: ProvidersService) {}

  @Get()
  @ApiOperation({
    summary: 'List hotels and airlines with their moderators (ACC-13, ACC-15)',
    description:
      'Sorted by name, 10 per page. Lets an admin pick a provider by name when assigning a moderator or changing its availability.',
  })
  list(@Query() query: ListProvidersQuery) {
    return this.providers.list(query);
  }

  @Patch(':type/:id/deactivate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Deactivate a hotel or an airline (ACC-15)' })
  @ApiParam({ name: 'type', enum: PROVIDER_TYPES })
  @ApiBadRequestResponse({ description: 'Already deactivated or bad id' })
  @ApiNotFoundResponse({ description: 'No such hotel or airline' })
  deactivate(
    @Param() { type, id }: ProviderParams,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.providers.setActive(type, id, false, request.user!.userId);
  }

  @Patch(':type/:id/reactivate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reactivate a hotel or an airline (ACC-15)' })
  @ApiParam({ name: 'type', enum: PROVIDER_TYPES })
  @ApiBadRequestResponse({ description: 'Already active or bad id' })
  @ApiNotFoundResponse({ description: 'No such hotel or airline' })
  reactivate(
    @Param() { type, id }: ProviderParams,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.providers.setActive(type, id, true, request.user!.userId);
  }
}
