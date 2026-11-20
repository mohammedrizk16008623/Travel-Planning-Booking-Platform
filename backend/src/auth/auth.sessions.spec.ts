import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';

import { AccountActivityService } from '../account-activity/account-activity.service';
import { EmailVerificationService } from './email-verification.service';
import { User } from '../users/schemas/user.schema';
import {
  AuthService,
  hashRefreshToken,
  PASSWORD_CHANGE_REQUIRED,
} from './auth.service';

/**
 * ACC-05 / ACC-06 / ACC-07a / ACC-13: sessions slide with activity, refresh
 * tokens rotate, and a temporary password never gets a session.
 * Real JWTs (JwtModule) and real bcrypt; only the User model is faked.
 */
describe('AuthService sessions and temporary passwords', () => {
  let service: AuthService;
  let jwt: JwtService;

  const userModel = {
    findOne: jest.fn(),
    findById: jest.fn(),
    updateOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
  };

  const chain = (value: unknown) => ({
    select: jest.fn().mockReturnValue({
      exec: jest.fn().mockResolvedValue(value),
    }),
  });

  beforeEach(async () => {
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      providers: [
        AuthService,
        { provide: AccountActivityService, useValue: { record: jest.fn() } },
        {
          provide: EmailVerificationService,
          useValue: { createChallenge: () => undefined },
        },
        { provide: `${User.name}Model`, useValue: userModel },
      ],
    }).compile();
    service = moduleRef.get(AuthService);
    jwt = moduleRef.get(JwtService);
    userModel.updateOne.mockResolvedValue({ matchedCount: 1 });
  });

  async function account(overrides: Record<string, unknown> = {}) {
    return {
      _id: 'user123',
      name: 'Mona',
      email: 'mona@example.com',
      role: 'hotel_moderator',
      status: 'active',
      passwordHash: await bcrypt.hash('TempPass123', 4),
      failedLoginAttempts: 0,
      lockUntil: null as Date | null,
      mustChangePassword: false,
      ...overrides,
    };
  }

  function sessionUser(overrides: Record<string, unknown> = {}) {
    return {
      _id: 'user123',
      email: 'mona@example.com',
      role: 'user',
      status: 'active',
      activeSessionId: 'sid-1',
      refreshTokenHash: 'stored-hash',
      lastSessionActivity: new Date(Date.now() - 5 * 60 * 1000),
      mustChangePassword: false,
      ...overrides,
    };
  }

  const accessToken = (sid = 'sid-1') =>
    jwt.signAsync({ sub: 'user123', type: 'access', sid });

  describe('ACC-07a / ACC-13: temporary passwords', () => {
    it('login with a temporary password is 403 PASSWORD_CHANGE_REQUIRED and starts no session', async () => {
      userModel.findOne.mockReturnValue(
        chain(await account({ mustChangePassword: true })),
      );

      const error = await service
        .login({ email: 'mona@example.com', password: 'TempPass123' })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        code: PASSWORD_CHANGE_REQUIRED,
      });
      // Only the failed-attempt counter was reset; no session was stored.
      expect(userModel.updateOne).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(userModel.updateOne.mock.calls)).not.toContain(
        'activeSessionId',
      );
    });

    it('replaces the temporary password, clears the flag and logs in', async () => {
      const user = await account({ mustChangePassword: true });
      userModel.findOne.mockReturnValue(chain(user));

      const result = await service.changeTemporaryPassword({
        email: 'Mona@Example.com ',
        temporaryPassword: 'TempPass123',
        newPassword: 'MyOwnPass456',
      });

      const [filter, update] = userModel.updateOne.mock.calls[1] as [
        Record<string, unknown>,
        { $set: { passwordHash: string; mustChangePassword: boolean } },
      ];
      expect(filter).toMatchObject({
        _id: 'user123',
        passwordHash: user.passwordHash,
        mustChangePassword: true,
      });
      expect(update.$set.mustChangePassword).toBe(false);
      await expect(
        bcrypt.compare('MyOwnPass456', update.$set.passwordHash),
      ).resolves.toBe(true);

      // Then a session is started.
      const sessionUpdate = userModel.updateOne.mock.calls[2] as [
        unknown,
        { $set: { activeSessionId: string } },
      ];
      expect(sessionUpdate[1].$set.activeSessionId).toEqual(expect.any(String));
      expect(result.accessToken).toEqual(expect.any(String));
      expect(result.refreshToken).toEqual(expect.any(String));
    });

    it('a wrong temporary password counts as a failed login (ACC-05)', async () => {
      userModel.findOne.mockReturnValue(
        chain(await account({ mustChangePassword: true })),
      );
      userModel.findOneAndUpdate.mockResolvedValue({ lockUntil: null });

      await expect(
        service.changeTemporaryPassword({
          email: 'mona@example.com',
          temporaryPassword: 'Wrong999',
          newPassword: 'MyOwnPass456',
        }),
      ).rejects.toThrow('Invalid email or password');
      expect(userModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
      expect(userModel.updateOne).not.toHaveBeenCalled();
    });

    it('is refused for an account without a temporary password', async () => {
      userModel.findOne.mockReturnValue(chain(await account()));

      await expect(
        service.changeTemporaryPassword({
          email: 'mona@example.com',
          temporaryPassword: 'TempPass123',
          newPassword: 'MyOwnPass456',
        }),
      ).rejects.toThrow('does not have a temporary password');
    });

    it('the new password must differ from the temporary one', async () => {
      userModel.findOne.mockReturnValue(
        chain(await account({ mustChangePassword: true })),
      );

      await expect(
        service.changeTemporaryPassword({
          email: 'mona@example.com',
          temporaryPassword: 'TempPass123',
          newPassword: 'TempPass123',
        }),
      ).rejects.toThrow('must be different');
    });

    it('a session token of an account that must change its password is rejected', async () => {
      userModel.findById.mockReturnValue(
        chain(sessionUser({ mustChangePassword: true })),
      );

      await expect(
        service.verifyAccessToken(await accessToken()),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('ACC-04: account status is revealed only with the right password', () => {
    it('a suspended account with a WRONG password gets the generic message', async () => {
      userModel.findOne.mockReturnValue(
        chain(await account({ status: 'suspended' })),
      );

      await expect(
        service.login({ email: 'mona@example.com', password: 'Wrong999' }),
      ).rejects.toThrow('Invalid email or password');
    });

    it('a suspended account with the right password sees "Account suspended"', async () => {
      userModel.findOne.mockReturnValue(
        chain(await account({ status: 'suspended' })),
      );

      await expect(
        service.login({ email: 'mona@example.com', password: 'TempPass123' }),
      ).rejects.toThrow('Account suspended');
    });
  });

  describe('ACC-06: inactivity is measured from the last request', () => {
    it('a request less than a minute after the last write does not write again', async () => {
      userModel.findById.mockReturnValue(
        chain(sessionUser({ lastSessionActivity: new Date() })),
      );

      await expect(
        service.verifyAccessToken(await accessToken()),
      ).resolves.toEqual({ userId: 'user123', sessionId: 'sid-1' });
      expect(userModel.updateOne).not.toHaveBeenCalled();
    });

    it('is rejected if the session ended between the read and the write', async () => {
      userModel.findById.mockReturnValue(chain(sessionUser()));
      userModel.updateOne.mockResolvedValue({ matchedCount: 0 });

      await expect(
        service.verifyAccessToken(await accessToken()),
      ).rejects.toThrow('Session expired or invalid');
    });

    it('a refresh token is not accepted as an access token', async () => {
      const refreshLike = await jwt.signAsync({
        sub: 'user123',
        type: 'refresh',
        sid: 'sid-1',
      });

      await expect(service.verifyAccessToken(refreshLike)).rejects.toThrow(
        'Session expired or invalid',
      );
      expect(userModel.findById).not.toHaveBeenCalled();
    });
  });

  describe('ACC-06: refresh', () => {
    async function refreshSetup(lastActivityAgoMs = 10 * 60 * 1000) {
      const refreshToken = await jwt.signAsync({
        sub: 'user123',
        type: 'refresh',
        sid: 'sid-1',
      });
      const refreshTokenHash = hashRefreshToken(refreshToken);
      userModel.findById.mockReturnValue(
        chain(
          sessionUser({
            refreshTokenHash,
            lastSessionActivity: new Date(Date.now() - lastActivityAgoMs),
          }),
        ),
      );
      return { refreshToken, refreshTokenHash };
    }

    it('issues new tokens for the same session and replaces the stored hash', async () => {
      const { refreshToken, refreshTokenHash } = await refreshSetup();

      const tokens = await service.refreshSession(refreshToken);

      const [filter, update] = userModel.updateOne.mock.calls[0] as [
        Record<string, unknown>,
        { $set: { refreshTokenHash: string; lastSessionActivity: Date } },
      ];
      // Only if the presented token is still the current one.
      expect(filter).toMatchObject({
        activeSessionId: 'sid-1',
        refreshTokenHash,
      });
      expect(update.$set.refreshTokenHash).toBe(
        hashRefreshToken(tokens.refreshToken),
      );
      expect(tokens.refreshToken).not.toBe(refreshToken);
      expect(update.$set.lastSessionActivity).toBeInstanceOf(Date);

      const access = await jwt.verifyAsync<{ type: string; sid: string }>(
        tokens.accessToken,
      );
      expect(access).toMatchObject({ type: 'access', sid: 'sid-1' });
    });

    it('a refresh token that is not the stored one is rejected', async () => {
      await refreshSetup();
      const other = await jwt.signAsync({
        sub: 'user123',
        type: 'refresh',
        sid: 'sid-1',
        jti: 'another',
      });

      await expect(service.refreshSession(other)).rejects.toThrow(
        'Session expired or invalid',
      );
      expect(userModel.updateOne).not.toHaveBeenCalled();
    });

    it('a session inactive for 30 minutes cannot be refreshed', async () => {
      const { refreshToken } = await refreshSetup(31 * 60 * 1000);

      await expect(service.refreshSession(refreshToken)).rejects.toThrow(
        'Session expired or invalid',
      );
    });

    it('of two refreshes with the same token, the second is rejected', async () => {
      const { refreshToken } = await refreshSetup();
      userModel.updateOne.mockResolvedValue({ matchedCount: 0 });

      await expect(service.refreshSession(refreshToken)).rejects.toThrow(
        'Session expired or invalid',
      );
    });

    it('an access token is not accepted as a refresh token', async () => {
      await expect(service.refreshSession(await accessToken())).rejects.toThrow(
        'Session expired or invalid',
      );
    });
  });
});
