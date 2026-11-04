import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

import { UserRole } from '../../users/schemas/user.schema';
import { AuthenticatedUser } from './authenticated-user';

/**
 * Itinerary features belong to the "Registered User" actor (ITN-01..ITN-26).
 * Admins and moderators are rejected with 403. Must run after
 * ItineraryJwtAuthGuard.
 */
@Injectable()
export class TravelerOnlyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();

    if (request.user?.role !== UserRole.USER) {
      throw new ForbiddenException(
        'Only registered travellers can manage itineraries',
      );
    }
    return true;
  }
}
