import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation } from '@nestjs/swagger';
import type { Request } from 'express';
import { AdminService } from './admin.service';
import { CreateModeratorDto } from './dto/create-moderator.dto';

@Controller('api/admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  // ACC-13: Create moderator account
  @Post('moderators')
  @HttpCode(HttpStatus.CREATED)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Admin creates a moderator account (ACC-13)',
  })
  async createModerator(
    @Body() createModeratorDto: CreateModeratorDto,
    @Req() request: Request,
  ) {
    const cookies = request.cookies as Record<string, string> | undefined;

    return this.adminService.createModerator(
      createModeratorDto,
      cookies?.access_token ?? '',
    );
  }

  // ACC-07a: Admin resets user or moderator password
  @Post('users/:id/reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Admin resets a user or moderator password (ACC-07a)',
  })
  async resetUserPassword(
    @Param('id') userId: string,
    @Req() request: Request,
  ) {
    const cookies = request.cookies as Record<string, string> | undefined;

    return this.adminService.resetUserPassword(
      userId,
      cookies?.access_token ?? '',
    );
  }
}
