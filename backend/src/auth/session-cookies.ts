import type { CookieOptions, Response } from 'express';
import type { IssuedSession } from './auth.service';

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';

/** ACC-19. Issuing and clearing cookies must use the same paths and flags. */
const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
} satisfies CookieOptions;

const accessOptions = { ...cookieOptions, path: '/' };
const refreshOptions = { ...cookieOptions, path: '/api/auth' };

export function setSessionCookies(
  response: Response,
  session: IssuedSession,
): void {
  response.cookie(ACCESS_COOKIE, session.accessToken, {
    ...accessOptions,
    maxAge: 60 * 60 * 1000,
  });
  response.cookie(REFRESH_COOKIE, session.refreshToken, {
    ...refreshOptions,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookies(response: Response): void {
  response.clearCookie(ACCESS_COOKIE, accessOptions);
  response.clearCookie(REFRESH_COOKIE, refreshOptions);
}
