import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiQuery } from '@nestjs/swagger';
import type { Request } from 'express';
import { AdminService } from './admin.service';
import { UserRole, UserStatus } from '../users/schemas/user.schema';

@Controller('api/admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('accounts')
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'List registered accounts (ACC-14)',
  })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'search', required: false, type: String })
  @ApiQuery({ name: 'role', required: false, enum: UserRole })
  @ApiQuery({ name: 'status', required: false, enum: UserStatus })
  async listAccounts(
    @Req() request: Request,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('role') role?: string,
    @Query('status') status?: string,
  ) {
    const cookies = request.cookies as Record<string, string> | undefined;

    return this.adminService.listAccounts(
      {
        page,
        limit,
        search,
        role,
        status,
      },
      cookies?.access_token ?? '',
    );
  }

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

  @Patch('accounts/:id/suspend')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Suspend a registered account (ACC-15)',
  })
  async suspendAccount(@Param('id') userId: string, @Req() request: Request) {
    const cookies = request.cookies as Record<string, string> | undefined;

    return this.adminService.suspendAccount(
      userId,
      cookies?.access_token ?? '',
    );
  }
}
