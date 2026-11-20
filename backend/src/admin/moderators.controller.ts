import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../users/schemas/user.schema';
import { CreateModeratorDto } from './dto/create-moderator.dto';
import { ModeratorsService } from './moderators.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('api/admin/moderators')
export class ModeratorsController {
  constructor(private readonly moderatorsService: ModeratorsService) {}

  @Post()
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Create a hotel or airline moderator (ACC-13)',
  })
  createModerator(
    @Body() dto: CreateModeratorDto,
    @Req() request: AuthenticatedRequest,
  ) {
    // JwtAuthGuard always sets request.user before this runs.
    return this.moderatorsService.createModerator(dto, request.user!.userId);
  }
}
