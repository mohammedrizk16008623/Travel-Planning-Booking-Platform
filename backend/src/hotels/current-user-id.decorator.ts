import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';

import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';

/**
 * Injects the id of the logged-in user that the shared JwtAuthGuard
 * (src/auth/guards) attached to the request. Used by the hotel and hotel
 * booking routes; must run after JwtAuthGuard.
 */
export const CurrentUserId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user?.userId) {
      throw new UnauthorizedException('Authentication required');
    }
    return request.user.userId;
  },
);
