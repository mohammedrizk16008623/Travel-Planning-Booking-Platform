import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../users/schemas/user.schema';
import {
  ContentParams,
  ReportIdParam,
  ResolveReportDto,
} from './dto/moderation.dto';
import { ModerationService } from './moderation.service';

/** GEN-10: report handling and direct moderation by admins. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('api/admin')
export class ModerationController {
  constructor(private readonly moderationService: ModerationService) {}

  @Get('reports')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'List reports (GEN-10)' })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['open', 'dismissed', 'hidden', 'deleted'],
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 10 })
  listReports(
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.moderationService.listReports(status, page, limit);
  }

  @Patch('reports/:id')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Resolve a report: dismiss, hide or delete (GEN-10)',
  })
  resolveReport(
    @Param() { id }: ReportIdParam,
    @Body() body: ResolveReportDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.moderationService.resolveReport(
      id,
      body.resolution,
      request.user!.userId,
    );
  }

  @Get('content/:type/:id')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Inspect reported or hidden content (GEN-10)' })
  readContent(
    @Param() { type, id }: ContentParams,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.moderationService.readContent(type, id, request.user!.userId);
  }

  @Patch('content/:type/:id/hide')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Hide a post, comment, review or itinerary (GEN-10)',
  })
  hideContent(
    @Param() { type, id }: ContentParams,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.moderationService.hideContent(type, id, request.user!.userId);
  }

  @Delete('content/:type/:id')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Delete a post, comment, review or itinerary (GEN-10)',
  })
  deleteContent(
    @Param() { type, id }: ContentParams,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.moderationService.deleteContent(type, id, request.user!.userId);
  }
}
