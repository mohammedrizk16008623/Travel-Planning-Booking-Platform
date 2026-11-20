import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UserRole } from '../users/schemas/user.schema';
import { CreateReportDto } from './dto/create-report.dto';
import { ModerationService } from './moderation.service';

/** GEN-09: a registered user reports content. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.USER)
@Controller('api/reports')
export class ReportsController {
  constructor(private readonly moderationService: ModerationService) {}

  @Post()
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Report a post, comment, review or itinerary (GEN-09)',
  })
  createReport(
    @Body() dto: CreateReportDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.moderationService.createReport(request.user!.userId, dto);
  }
}
