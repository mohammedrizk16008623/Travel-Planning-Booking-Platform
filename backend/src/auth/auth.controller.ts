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
import { ApiOperation } from '@nestjs/swagger';
import type { CookieOptions, Request, Response } from 'express';
import { AuthService, IssuedSession } from './auth.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ChangeTemporaryPasswordDto } from './dto/change-temporary-password.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

/** ACC-19: both tokens live only in httpOnly cookies. */
const ACCESS_COOKIE = 'access_token';
const REFRESH_COOKIE = 'refresh_token';

function baseCookieOptions(path: string): CookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path,
  };
}

const ACCESS_COOKIE_OPTIONS = baseCookieOptions('/');
// The refresh token is sent only to the auth routes that use it.
const REFRESH_COOKIE_OPTIONS = baseCookieOptions('/api/auth');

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

function setSessionCookies(response: Response, session: IssuedSession): void {
  response.cookie(ACCESS_COOKIE, session.accessToken, {
    ...ACCESS_COOKIE_OPTIONS,
    maxAge: 60 * 60 * 1000,
  });

  response.cookie(REFRESH_COOKIE, session.refreshToken, {
    ...REFRESH_COOKIE_OPTIONS,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function clearSessionCookies(response: Response): void {
  response.clearCookie(ACCESS_COOKIE, ACCESS_COOKIE_OPTIONS);
  response.clearCookie(REFRESH_COOKIE, REFRESH_COOKIE_OPTIONS);
}
