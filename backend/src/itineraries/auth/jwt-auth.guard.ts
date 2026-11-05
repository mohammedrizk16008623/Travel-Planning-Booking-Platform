import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import type { Request } from 'express';
import { Model } from 'mongoose';

import { User, UserStatus } from '../../users/schemas/user.schema';
import { AuthenticatedUser } from './authenticated-user';

export const ACCESS_TOKEN_COOKIE = 'access_token';

interface AccessTokenPayload {
  sub: string;
  email: string;
  role: string;
  type: 'access';
  sid: string;
}

/**
 * Protects itinerary routes.
 *
 * Reads the httpOnly `access_token` cookie set by POST /api/auth/login,
 * verifies its signature and expiry, and re-checks the account status so a
 * suspended or deactivated user is rejected even if their token has not
 * expired yet. On success the user is attached to `request.user`.
 */
@Injectable()
export class ItineraryJwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    @InjectModel(User.name) private readonly userModel: Model<User>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();
    request.user = await this.authenticate(request);
    return true;
  }

  /**
   * Optional login, for routes that guests may also use (e.g. images of a
   * public itinerary): returns the logged-in user, or null for a guest.
   * Never throws; an invalid, expired or suspended session counts as a guest.
   */
  async identify(request: Request): Promise<AuthenticatedUser | null> {
    try {
      return await this.authenticate(request);
    } catch {
      return null;
    }
  }

  /** Throws 401 (no/invalid session) or 403 (account not active). */
  async authenticate(request: Request): Promise<AuthenticatedUser> {
    const cookies = request.cookies as Record<string, string> | undefined;
    const token = cookies?.[ACCESS_TOKEN_COOKIE];
    if (!token) {
      throw new UnauthorizedException('Authentication required');
    }

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw new UnauthorizedException('Session expired or invalid');
    }

    if (
      typeof payload.sub !== 'string' ||
      !payload.sub ||
      payload.type !== 'access' ||
      typeof payload.sid !== 'string' ||
      !payload.sid
    ) {
      throw new UnauthorizedException('Session expired or invalid');
    }

    const now = new Date();
    const inactivityCutoff = new Date(now.getTime() - 30 * 60 * 1000);

    const user = await this.userModel
      .findById(payload.sub)
      .select('name role status +activeSessionId')
      .lean()
      .exec();

    if (!user) {
      throw new UnauthorizedException('Session expired or invalid');
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException(
        user.status === UserStatus.SUSPENDED
          ? 'Account suspended'
          : 'Account is not active',
      );
    }

    // Atomically verify the session and update its last activity.
    // A logged-out, replaced, or expired session cannot be revived.
    const result = await this.userModel.updateOne(
      {
        _id: user._id,
        status: UserStatus.ACTIVE,
        activeSessionId: payload.sid,
        refreshTokenHash: { $type: 'string' },
        lastSessionActivity: {
          $gt: inactivityCutoff,
          $lte: now,
        },
      },
      {
        $set: {
          lastSessionActivity: now,
        },
      },
    );

    if (result.matchedCount === 0) {
      throw new UnauthorizedException('Session expired or invalid');
    }

    return {
      userId: payload.sub,
      name: user.name,
      role: user.role,
    };
  }
}
