import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

import { AuthService } from '../auth/auth.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UsersService } from './users.service';

@Controller('api/users')
export class UsersController {
  constructor(
    private readonly authService: AuthService,
    private readonly usersService: UsersService,
  ) {}

  @Get('me')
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

  @Delete('me')
  async deleteMe(@Req() request: Request) {
    const cookies = request.cookies as Record<string, string> | undefined;
    const accessToken = cookies?.access_token;

    if (!accessToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const session = await this.authService.verifyAccessToken(accessToken);

    return this.usersService.deleteMyAccount(session.userId);
  }
}
