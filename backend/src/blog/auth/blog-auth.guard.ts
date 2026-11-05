import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import type { Request } from 'express';
import { Model } from 'mongoose';

import { User, UserRole, UserStatus } from '../../users/schemas/user.schema';

/** Cookie set by POST /api/auth/login (ACC-04, ACC-19). */
export const ACCESS_TOKEN_COOKIE = 'access_token';

/** The logged-in user, as seen by the blog routes. */
export interface BlogUser {
  userId: string;
  name: string;
  role: UserRole;
}

interface AccessTokenPayload {
  sub: string;
  email: string;
  role: string;
}

type RequestWithUser = Request & { user?: BlogUser };

/**
 * Protects blog routes (same approach as the itineraries module).
 *
 * Reads the httpOnly `access_token` cookie set by POST /api/auth/login,
 * verifies it, and re-checks the account status on every request, so a
 * suspended or deactivated user is rejected even if their token has not
 * expired yet. On success the user is attached to `request.user`.
 *
 * Login itself (ACC-04) belongs to the auth module; this guard only reads the
 * cookie that login sets.
 */
@Injectable()
export class BlogAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    @InjectModel(User.name) private readonly userModel: Model<User>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    request.user = await this.authenticate(request);
    return true;
  }

  /**
   * Optional login, for routes guests may also use (e.g. viewing a post).
   * Returns the logged-in user, or null for a guest. Never throws: an
   * invalid, expired or suspended session counts as a guest.
   */
  async identify(request: Request): Promise<BlogUser | null> {
    try {
      return await this.authenticate(request);
    } catch {
      return null;
    }
  }

  /** Throws 401 (no/invalid session) or 403 (account not active). */
  async authenticate(request: Request): Promise<BlogUser> {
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

    const user = await this.userModel
      .findById(payload.sub)
      .select('name role status')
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

    return { userId: payload.sub, name: user.name, role: user.role };
  }
}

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
