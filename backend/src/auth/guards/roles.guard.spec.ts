import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService } from '../auth.service';
import { UserRole } from '../../users/schemas/user.schema';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  const getAllAndOverride = jest.fn();
  const getAuthenticatedUser = jest.fn();

  const reflector = {
    getAllAndOverride,
  } as unknown as Reflector;

  const authService = {
    getAuthenticatedUser,
  } as unknown as AuthService;

  const guard = new RolesGuard(reflector, authService);

  const createContext = (user?: { userId: string; sessionId: string }) =>
    ({
      getHandler: () => jest.fn(),
      getClass: () => class TestController {},
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('allows endpoints without role restrictions', async () => {
    getAllAndOverride.mockReturnValue(undefined);

    await expect(guard.canActivate(createContext())).resolves.toBe(true);
  });

  it('rejects unauthenticated requests to admin endpoints', async () => {
    getAllAndOverride.mockReturnValue([UserRole.ADMIN]);

    await expect(guard.canActivate(createContext())).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects authenticated non-admin users', async () => {
    getAllAndOverride.mockReturnValue([UserRole.ADMIN]);
    getAuthenticatedUser.mockResolvedValue({
      role: 'traveler',
    });

    await expect(
      guard.canActivate(
        createContext({
          userId: 'user-123',
          sessionId: 'session-123',
        }),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows authenticated admins', async () => {
    getAllAndOverride.mockReturnValue([UserRole.ADMIN]);
    getAuthenticatedUser.mockResolvedValue({
      role: UserRole.ADMIN,
    });

    await expect(
      guard.canActivate(
        createContext({
          userId: 'admin-123',
          sessionId: 'session-123',
        }),
      ),
    ).resolves.toBe(true);

    expect(getAuthenticatedUser).toHaveBeenCalledWith('admin-123');
  });
});
