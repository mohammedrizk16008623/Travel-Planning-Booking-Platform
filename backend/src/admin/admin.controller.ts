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

  @Patch('accounts/:id/reactivate')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Reactivate a suspended account (ACC-16)',
  })
  async reactivateAccount(
    @Param('id') userId: string,
    @Req() request: Request,
  ) {
    const cookies = request.cookies as Record<string, string> | undefined;

    return this.adminService.reactivateAccount(
      userId,
      cookies?.access_token ?? '',
    );
  }
}
