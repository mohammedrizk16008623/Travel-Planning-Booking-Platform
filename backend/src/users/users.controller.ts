import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation } from '@nestjs/swagger';
import type { Request, Response } from 'express';

import { AuthService } from '../auth/auth.service';
import { clearSessionCookies } from '../auth/session-cookies';
import { AccountDeactivationService } from './account-deactivation.service';
import { DeactivateAccountDto } from './dto/deactivate-account.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UsersService } from './users.service';

@Controller('api/users')
export class UsersController {
  constructor(
    private readonly authService: AuthService,
    private readonly usersService: UsersService,
    private readonly accountDeactivation: AccountDeactivationService,
  ) {}

  @Get('me')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'View my profile (ACC-11)' })
  async getMe(@Req() request: Request) {
    const cookies = request.cookies as Record<string, string> | undefined;

    const accessToken = cookies?.access_token;

    if (!accessToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const session = await this.authService.verifyAccessToken(accessToken);

    return this.usersService.getMyProfile(session.userId);
  }

  @Patch('me')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Update my profile (ACC-09)' })
  async updateMe(
    @Req() request: Request,
    @Body() updateProfileDto: UpdateProfileDto,
  ) {
    const cookies = request.cookies as Record<string, string> | undefined;

    const accessToken = cookies?.access_token;

    if (!accessToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const session = await this.authService.verifyAccessToken(accessToken);

    return this.usersService.updateMyProfile(session.userId, updateProfileDto);
  }

  /**
   * ACC-12: deactivate my own account. The current password confirms it.
   * The session ends and the cookies are cleared.
   */
  @Post('me/deactivate')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Deactivate my account (ACC-12)' })
  async deactivateMe(
    @Req() request: Request,
    @Body() dto: DeactivateAccountDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const cookies = request.cookies as Record<string, string> | undefined;

    const accessToken = cookies?.access_token;

    if (!accessToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const session = await this.authService.verifyAccessToken(accessToken);

    const result = await this.accountDeactivation.deactivate(
      session.userId,
      dto.password,
    );

    clearSessionCookies(response);

    return result;
  }
}
