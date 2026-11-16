import {
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation } from '@nestjs/swagger';
import type { Request } from 'express';
import { AdminService } from './admin.service';

@Controller('api/admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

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
