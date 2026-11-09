import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import type { AuthenticatedUser } from '../../itineraries/auth/authenticated-user';
import {
  ACCESS_TOKEN_COOKIE,
  ItineraryJwtAuthGuard,
} from '../../itineraries/auth/jwt-auth.guard';
import { UserRole } from '../../users/schemas/user.schema';

/** Cookie set by POST /api/auth/login (ACC-04). */
export { ACCESS_TOKEN_COOKIE };

/** The logged-in user, as seen by the hotel routes. */
export type HotelUser = AuthenticatedUser;

type RequestWithUser = Request & { user?: HotelUser };

/**
 * Protects hotel management routes with the same session check as the
 * itineraries and blog modules (reused rather than copied): it reads the
 * httpOnly `access_token` cookie set by POST /api/auth/login, verifies it and
 * re-checks the account status on every request.
 *
 * TODO: switch to the shared JwtAuthGuard/RolesGuard once one is merged
 * into develop; no shared guard exists yet.
 */
@Injectable()
export class HotelsAuthGuard extends ItineraryJwtAuthGuard {}

export const HOTEL_ROLES_KEY = 'hotelRoles';

/** Roles allowed to call a hotel route (Section 6.1). */
export const HotelRoles = (...roles: UserRole[]) =>
  SetMetadata(HOTEL_ROLES_KEY, roles);

/**
 * Rejects users whose role is not listed in @HotelRoles(...) with 403.
 * Must run after HotelsAuthGuard. Ownership of a specific hotel is checked
 * in HotelsService, since it needs the hotel document.
 */
@Injectable()
export class HotelRolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(
      HOTEL_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!roles || roles.length === 0) {
      return true;
    }
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    if (!request.user || !roles.includes(request.user.role)) {
      throw new ForbiddenException(
        'You do not have permission to perform this action',
      );
    }
    return true;
  }
}

/** Injects the user that HotelsAuthGuard attached to the request. */
export const CurrentHotelUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): HotelUser => {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    return request.user as HotelUser;
  },
);
