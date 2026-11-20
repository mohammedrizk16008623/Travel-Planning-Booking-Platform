import {
  BadRequestException,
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
import { IsIn } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../users/schemas/user.schema';
import { ModerationService } from './moderation.service';

class ResolveReportDto {
  @IsIn(['dismiss', 'hide', 'delete'])
  resolution!: 'dismiss' | 'hide' | 'delete';
}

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
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    example: 1,
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    example: 10,
  })
  listReports(
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.moderationService.listReports(status, page, limit);
  }

  @Patch('reports/:id')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Resolve a report (GEN-10)' })
  resolveReport(
    @Param('id') id: string,
    @Body() body: ResolveReportDto,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) {
      throw new BadRequestException('Missing authenticated user');
    }

    return this.moderationService.resolveReport(
      id,
      body.resolution,
      request.user.userId,
    );
  }

  @Delete('content/:type/:id')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Delete content (GEN-10)' })
  deleteContent(@Param('type') type: string, @Param('id') id: string) {
    return this.moderationService.deleteContent(type, id);
  }
}
