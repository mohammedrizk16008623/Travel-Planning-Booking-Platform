import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Res,
  HttpCode,
  HttpStatus,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';

@Controller('api/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  async register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }

  @Post('login')
  async login(
    @Body() loginDto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.login(loginDto);

    response.cookie('access_token', result.accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 1000,
      path: '/',
    });

    response.cookie('refresh_token', result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/api/auth',
    });

    return {
      message: result.message,
      user: result.user,
    };
  }

  @Get('me')
  async getMe(@Req() request: Request) {
    const cookies = request.cookies as Record<string, string> | undefined;

    const accessToken = cookies?.access_token;

    if (!accessToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const session = await this.authService.verifyAccessToken(accessToken);

    return this.authService.getAuthenticatedUser(session.userId);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const cookies = request.cookies as Record<string, string> | undefined;

    const accessToken = cookies?.access_token;
    const refreshToken = cookies?.refresh_token;

    let session: { userId: string; sessionId: string } | null = null;

    if (accessToken) {
      try {
        session = await this.authService.verifyAccessToken(accessToken);
      } catch {
        // Try the refresh token if the access token is invalid or expired.
      }
    }

    if (!session && refreshToken) {
      try {
        session = await this.authService.verifyRefreshToken(refreshToken);
      } catch {
        // Invalid or expired sessions cannot be authenticated.
      }
    }

    if (session) {
      await this.authService.logout(session.userId, session.sessionId);
    }

    response.clearCookie('access_token', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });

    response.clearCookie('refresh_token', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/auth',
    });

    return { message: 'Logout successful' };
  }

  @Patch('change-password')
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @Body() changePasswordDto: ChangePasswordDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const cookies = request.cookies as Record<string, string> | undefined;
    const accessToken = cookies?.access_token;

    if (!accessToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const session = await this.authService.verifyAccessToken(accessToken);

    const result = await this.authService.changePassword(
      session.userId,
      changePasswordDto,
    );

    response.clearCookie('access_token', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });

    response.clearCookie('refresh_token', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/auth',
    });

    return result;
  }
}
