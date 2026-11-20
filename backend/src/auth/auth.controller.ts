import {
  Body,
  Controller,
  Get,
  Header,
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
import { AuthService } from './auth.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ChangeTemporaryPasswordDto } from './dto/change-temporary-password.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import {
  ACCESS_COOKIE,
  clearSessionCookies,
  REFRESH_COOKIE,
  setSessionCookies,
} from './session-cookies';

@Controller('api/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @ApiOperation({
    summary: 'Register an account (ACC-01, ACC-02)',
    description:
      'When email verification is enabled, returns emailVerificationRequired and verificationEmailSent.',
  })
  async register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }

  @Post('login')
  @ApiOperation({
    summary: 'Sign in to an account (ACC-04)',
    description:
      'Unverified registrations receive EMAIL_VERIFICATION_REQUIRED.',
  })
  async login(
    @Body() loginDto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.login(loginDto);

    setSessionCookies(response, result);

    return {
      message: result.message,
      user: result.user,
    };
  }

  /**
   * ACC-07a / ACC-13: an account with a temporary password (login answered
   * 403 PASSWORD_CHANGE_REQUIRED) sets its own password here and is logged in.
   */
  @Post('change-temporary-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Replace an admin-set temporary password and log in (ACC-07a, ACC-13)',
  })
  async changeTemporaryPassword(
    @Body() dto: ChangeTemporaryPasswordDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.changeTemporaryPassword(dto);

    setSessionCookies(response, result);

    return {
      message: result.message,
      user: result.user,
    };
  }

  /**
   * ACC-06 / ACC-19: new access and refresh cookies for the current session,
   * using the refresh_token cookie. Fails (401) once the session was logged
   * out, replaced by a newer login, or inactive for 30 minutes.
   */
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Renew the session cookies (ACC-06)' })
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const refreshToken = readCookie(request, REFRESH_COOKIE);

    if (!refreshToken) {
      throw new UnauthorizedException('Authentication required');
    }

    try {
      setSessionCookies(
        response,
        await this.authService.refreshSession(refreshToken),
      );
    } catch (error) {
      // A dead session's cookies are useless; remove them.
      clearSessionCookies(response);
      throw error;
    }

    return { message: 'Session refreshed' };
  }

  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Get the current signed-in user (ACC-19)' })
  async getMe(@Req() request: Request) {
    const accessToken = readCookie(request, ACCESS_COOKIE);

    if (!accessToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const session = await this.authService.verifyAccessToken(accessToken);

    return this.authService.getAuthenticatedUser(session.userId);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Log out: end the session and clear the cookies (ACC-06)',
  })
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const accessToken = readCookie(request, ACCESS_COOKIE);
    const refreshToken = readCookie(request, REFRESH_COOKIE);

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

    clearSessionCookies(response);

    return { message: 'Logout successful' };
  }

  @Patch('change-password')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Change my password (ACC-08)' })
  async changePassword(
    @Body() changePasswordDto: ChangePasswordDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const accessToken = readCookie(request, ACCESS_COOKIE);

    if (!accessToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const session = await this.authService.verifyAccessToken(accessToken);

    const result = await this.authService.changePassword(
      session.userId,
      changePasswordDto,
    );

    clearSessionCookies(response);

    return result;
  }
}

function readCookie(request: Request, name: string): string | undefined {
  const cookies = request.cookies as Record<string, string> | undefined;
  return cookies?.[name];
}
