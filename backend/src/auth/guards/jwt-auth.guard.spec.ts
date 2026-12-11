import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from './jwt-auth.guard';
import { AuthService } from '../auth.service';

describe('JwtAuthGuard', () => {
  const verifyAccessToken = jest.fn();

  const authService = {
    verifyAccessToken,
  } as unknown as AuthService;

  const reflector = { getAllAndOverride: jest.fn() };
  const guard = new JwtAuthGuard(
    authService,
    reflector as unknown as Reflector,
  );

  const createContext = (cookies?: Record<string, string>) => {
    const request: {
      cookies?: Record<string, string>;
      user?: unknown;
    } = { cookies };

    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
      getHandler: () => undefined,
      getClass: () => undefined,
    } as unknown as ExecutionContext;

    return { context, request };
  };

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('rejects requests without an access token', async () => {
    const { context } = createContext();

    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects invalid or expired tokens', async () => {
    const { context } = createContext({
      access_token: 'invalid-token',
    });

    verifyAccessToken.mockRejectedValue(
      new UnauthorizedException('Invalid token'),
    );

    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('allows valid sessions and attaches the user to the request', async () => {
    const { context, request } = createContext({
      access_token: 'valid-token',
    });

    const session = {
      userId: 'user-123',
      sessionId: 'session-123',
    };

    verifyAccessToken.mockResolvedValue(session);

    await expect(guard.canActivate(context)).resolves.toBe(true);

    expect(verifyAccessToken).toHaveBeenCalledWith('valid-token', {
      recordActivity: true,
    });
    expect(request.user).toEqual(session);
  });

  it('does not count a background poll as activity (ACC-06)', async () => {
    const { context } = createContext({ access_token: 'valid-token' });
    reflector.getAllAndOverride.mockReturnValue(true);
    verifyAccessToken.mockResolvedValue({ userId: 'u', sessionId: 's' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(verifyAccessToken).toHaveBeenCalledWith('valid-token', {
      recordActivity: false,
    });
  });
});
