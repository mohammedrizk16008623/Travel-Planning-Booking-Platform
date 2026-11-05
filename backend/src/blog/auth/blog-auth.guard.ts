import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

import type { AuthenticatedUser } from '../../itineraries/auth/authenticated-user';
import {
  ACCESS_TOKEN_COOKIE,
  ItineraryJwtAuthGuard,
} from '../../itineraries/auth/jwt-auth.guard';
import { UserRole } from '../../users/schemas/user.schema';

/** Cookie set by POST /api/auth/login (ACC-04, ACC-19). */
export { ACCESS_TOKEN_COOKIE };

/** The logged-in user, as seen by the blog routes. */
export type BlogUser = AuthenticatedUser;

type RequestWithUser = Request & { user?: BlogUser };

/**
 * Protects blog routes with the same session check as the itineraries
 * module, reused rather than copied: it reads the httpOnly `access_token`
 * cookie set by POST /api/auth/login, verifies it, and re-checks the account
 * status on every request, so a suspended or deactivated user is rejected
 * even if their token has not expired yet. `identify()` is the optional-login
 * variant for routes guests may also use.
 *
 * Login itself (ACC-04) belongs to the auth module; this guard only reads the
 * cookie that login sets.
 */
@Injectable()
export class BlogAuthGuard extends ItineraryJwtAuthGuard {}

/**
 * Writing to the blog (posting, commenting, liking) belongs to the
 * "Registered User" actor (BLG-01..BLG-10). Admins and moderators get 403.
 * Must run after BlogAuthGuard.
 */
@Injectable()
export class RegisteredUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    if (request.user?.role !== UserRole.USER) {
      throw new ForbiddenException(
        'Only registered users can post, comment or like',
      );
    }
    return true;
  }
}

/** Injects the user that BlogAuthGuard attached to the request. */
export const CurrentBlogUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): BlogUser => {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    return request.user as BlogUser;
  },
);
