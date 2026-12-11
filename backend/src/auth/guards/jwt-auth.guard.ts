import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthService } from '../auth.service';
import { PASSIVE_SESSION } from '../decorators/passive-session.decorator';

export interface AuthenticatedRequest extends Request {
  user?: {
    userId: string;
    sessionId: string;
  };
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    const cookies = request.cookies as Record<string, string> | undefined;

    const token = cookies?.access_token;

    if (!token) {
      throw new UnauthorizedException('Authentication required');
    }

    // ACC-06: background polls check the session without extending it
    const passive = this.reflector.getAllAndOverride<boolean>(PASSIVE_SESSION, [
      context.getHandler(),
      context.getClass(),
    ]);
    request.user = await this.authService.verifyAccessToken(token, {
      recordActivity: !passive,
    });

    return true;
  }
}
