import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { AccountActivityService } from '../account-activity/account-activity.service';
import { EmailVerificationService } from './email-verification.service';
import { AuthService, hashRefreshToken } from './auth.service';
import { User } from '../users/schemas/user.schema';
import * as bcrypt from 'bcrypt';

describe('AuthService', () => {
  let service: AuthService;

  const mockUserModel = {
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn<
      Promise<unknown>,
      [Record<string, unknown>, unknown, Record<string, unknown>]
    >(),
    updateOne: jest.fn<
      Promise<unknown>,
      [Record<string, unknown>, Record<string, unknown>]
    >(),
    create: jest.fn(),
    findById: jest.fn(),
  };

  const mockJwtService = {
    signAsync: jest.fn<
      Promise<string>,
      [Record<string, unknown>, ...unknown[]]
    >(),
    verifyAsync: jest.fn(),
  };
  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: AccountActivityService, useValue: { record: jest.fn() } },
        {
          provide: EmailVerificationService,
          useValue: { createChallenge: () => undefined },
        },
        {
          provide: `${User.name}Model`,
          useValue: mockUserModel,
        },
        {
          provide: JwtService,
          useValue: mockJwtService,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should log in a user with valid credentials', async () => {
    const password = 'Password123';

    const mockUser = {
      _id: 'user123',
      name: 'Sam',
      email: 'sam@example.com',
      passwordHash: await bcrypt.hash(password, 12),
      role: 'user',
      status: 'active',
      failedLoginAttempts: 0,
      lockUntil: null,
      save: jest.fn().mockResolvedValue(undefined),
    };

    const mockExec = jest.fn().mockResolvedValue(mockUser);
    const mockSelect = jest.fn().mockReturnValue({ exec: mockExec });

    mockUserModel.findOne.mockReturnValue({
      select: mockSelect,
    });

    mockJwtService.signAsync.mockResolvedValue('mock-jwt-token');

    mockUserModel.updateOne.mockResolvedValue({
      acknowledged: true,
      matchedCount: 1,
      modifiedCount: 1,
    });

    const result = await service.login({
      email: 'sam@example.com',
      password,
    });

    expect(result.message).toBe('Login successful');
    expect(result.accessToken).toBe('mock-jwt-token');
    expect(result.user.email).toBe('sam@example.com');

    expect(mockUserModel.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: 'user123',
        status: 'active',
      }),
      {
        $set: {
          failedLoginAttempts: 0,
          lockUntil: null,
        },
      },
    );

    expect(mockUser.save).not.toHaveBeenCalled();

    const accessPayload = mockJwtService.signAsync.mock.calls[0][0] as {
      sid: string;
    };

    const refreshPayload = mockJwtService.signAsync.mock.calls[1][0] as {
      sid: string;
    };

    const sessionUpdate = mockUserModel.updateOne.mock.calls[1][1] as {
      $set: {
        refreshTokenHash: string;
        activeSessionId: string;
        lastSessionActivity: Date;
      };
    };

    expect(sessionUpdate.$set.refreshTokenHash).toEqual(expect.any(String));
    expect(sessionUpdate.$set.refreshTokenHash).not.toBe('mock-jwt-token');

    expect(sessionUpdate.$set.activeSessionId).toBe(accessPayload.sid);
    expect(sessionUpdate.$set.lastSessionActivity).toBeInstanceOf(Date);

    expect(mockJwtService.signAsync).toHaveBeenNthCalledWith(1, {
      sub: 'user123',
      email: 'sam@example.com',
      role: 'user',
      type: 'access',
      sid: expect.any(String) as string,
    });

    expect(mockJwtService.signAsync).toHaveBeenNthCalledWith(
      2,
      {
        sub: 'user123',
        type: 'refresh',
        sid: expect.any(String) as string,
        jti: expect.any(String) as string,
      },
      { expiresIn: '7d' },
    );

    expect(accessPayload.sid).toBeTruthy();
    expect(refreshPayload.sid).toBe(accessPayload.sid);
  });

  it('should reject login when the email does not exist', async () => {
    const mockExec = jest.fn().mockResolvedValue(null);
    const mockSelect = jest.fn().mockReturnValue({
      exec: mockExec,
    });

    mockUserModel.findOne.mockReturnValue({
      select: mockSelect,
    });

    await expect(
      service.login({
        email: 'unknown@example.com',
        password: 'WrongPassword123',
      }),
    ).rejects.toThrow('Invalid email or password');

    expect(mockJwtService.signAsync).not.toHaveBeenCalled();
  });

  it('should reject an incorrect password and increment failed attempts', async () => {
    const mockUser = {
      _id: 'user123',
      email: 'sam@example.com',
      passwordHash: await bcrypt.hash('CorrectPassword123', 12),
      role: 'user',
      status: 'active',
      failedLoginAttempts: 0,
      lockUntil: null as Date | null,
      save: jest.fn().mockResolvedValue(undefined),
    };

    mockUserModel.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockUser),
      }),
    });
    mockUserModel.findOneAndUpdate.mockResolvedValue({
      ...mockUser,
      failedLoginAttempts: 1,
    });
    await expect(
      service.login({
        email: 'sam@example.com',
        password: 'WrongPassword123',
      }),
    ).rejects.toThrow('Invalid email or password');

    expect(mockUserModel.findOneAndUpdate).toHaveBeenCalledTimes(1);

    const [filter, pipeline, options] =
      mockUserModel.findOneAndUpdate.mock.calls[0];

    expect(filter).toEqual(
      expect.objectContaining({
        _id: 'user123',
        status: 'active',
      }),
    );

    expect(pipeline).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          $set: expect.objectContaining({
            failedLoginAttempts: expect.any(Object) as unknown,
          }) as unknown,
        }),
        expect.objectContaining({
          $set: expect.objectContaining({
            lockUntil: expect.any(Object) as unknown,
          }) as unknown,
        }),
      ]),
    );

    expect(options).toEqual({ new: true, updatePipeline: true });

    expect(mockUserModel.updateOne).not.toHaveBeenCalled();
    expect(mockUser.save).not.toHaveBeenCalled();
    expect(mockJwtService.signAsync).not.toHaveBeenCalled();
  });

  it('should lock the account for 15 minutes after the fifth failed attempt', async () => {
    const mockUser = {
      _id: 'user123',
      email: 'sam@example.com',
      passwordHash: await bcrypt.hash('CorrectPassword123', 12),
      role: 'user',
      status: 'active',
      failedLoginAttempts: 4,
      lockUntil: null as Date | null,
      save: jest.fn().mockResolvedValue(undefined),
    };

    mockUserModel.findOneAndUpdate.mockResolvedValue({
      ...mockUser,
      failedLoginAttempts: 5,
      lockUntil: new Date(Date.now() + 15 * 60 * 1000),
    });

    mockUserModel.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockUser),
      }),
    });

    await expect(
      service.login({
        email: 'sam@example.com',
        password: 'WrongPassword123',
      }),
    ).rejects.toThrow('Account temporarily locked. Please try again later.');

    expect(mockUserModel.findOneAndUpdate).toHaveBeenCalledTimes(1);

    const [filter, pipeline, options] =
      mockUserModel.findOneAndUpdate.mock.calls[0];

    expect(filter).toEqual(
      expect.objectContaining({
        _id: 'user123',
        status: 'active',
      }),
    );

    expect(pipeline).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          $set: expect.objectContaining({
            failedLoginAttempts: expect.any(Object) as unknown,
          }) as unknown,
        }),
        expect.objectContaining({
          $set: expect.objectContaining({
            lockUntil: expect.any(Object) as unknown,
          }) as unknown,
        }),
      ]),
    );

    expect(options).toEqual({ new: true, updatePipeline: true });

    expect(mockUserModel.updateOne).not.toHaveBeenCalled();
    expect(mockUser.save).not.toHaveBeenCalled();
    expect(mockJwtService.signAsync).not.toHaveBeenCalled();
  });

  it('should reject login while the account is locked', async () => {
    const mockUser = {
      _id: 'user123',
      email: 'sam@example.com',
      passwordHash: await bcrypt.hash('CorrectPassword123', 12),
      role: 'user',
      status: 'active',
      failedLoginAttempts: 5,
      lockUntil: new Date(Date.now() + 15 * 60 * 1000),
      save: jest.fn().mockResolvedValue(undefined),
    };

    mockUserModel.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockUser),
      }),
    });

    await expect(
      service.login({
        email: 'sam@example.com',
        password: 'CorrectPassword123',
      }),
    ).rejects.toThrow('Account temporarily locked. Please try again later.');

    expect(mockUser.failedLoginAttempts).toBe(5);
    expect(mockUser.save).not.toHaveBeenCalled();
    expect(mockJwtService.signAsync).not.toHaveBeenCalled();
  });

  it('should reject login for a suspended account', async () => {
    const mockUser = {
      _id: 'user123',
      email: 'sam@example.com',
      passwordHash: await bcrypt.hash('CorrectPassword123', 12),
      role: 'user',
      status: 'suspended',
      failedLoginAttempts: 0,
      lockUntil: null,
      save: jest.fn().mockResolvedValue(undefined),
    };

    mockUserModel.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockUser),
      }),
    });

    await expect(
      service.login({
        email: 'sam@example.com',
        password: 'CorrectPassword123',
      }),
    ).rejects.toThrow('Account suspended');

    expect(mockUser.save).not.toHaveBeenCalled();
    expect(mockJwtService.signAsync).not.toHaveBeenCalled();
  });

  it('should allow login after lockout expires and reset failed attempts', async () => {
    const password = 'CorrectPassword123';

    const mockUser = {
      _id: 'user123',
      name: 'Sam',
      email: 'sam@example.com',
      passwordHash: await bcrypt.hash(password, 12),
      role: 'user',
      status: 'active',
      failedLoginAttempts: 5,
      lockUntil: new Date(Date.now() - 60 * 1000),
      save: jest.fn().mockResolvedValue(undefined),
    };

    mockUserModel.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockUser),
      }),
    });

    mockJwtService.signAsync.mockResolvedValue('mock-jwt-token');

    mockUserModel.updateOne.mockResolvedValue({
      acknowledged: true,
      matchedCount: 1,
      modifiedCount: 1,
    });

    const result = await service.login({
      email: 'sam@example.com',
      password,
    });

    expect(result.message).toBe('Login successful');
    expect(result.accessToken).toBe('mock-jwt-token');

    expect(mockUserModel.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: 'user123',
        status: 'active',
        $or: expect.any(Array) as unknown,
      }),
      {
        $set: {
          failedLoginAttempts: 0,
          lockUntil: null,
        },
      },
    );

    expect(mockUser.save).not.toHaveBeenCalled();

    expect(mockJwtService.signAsync).toHaveBeenCalledTimes(2);
  });

  it('should revoke the active session on logout', async () => {
    mockUserModel.updateOne.mockResolvedValue({
      acknowledged: true,
      matchedCount: 1,
      modifiedCount: 1,
    });

    await service.logout('user123', 'test-session-id');

    expect(mockUserModel.updateOne).toHaveBeenCalledWith(
      {
        _id: 'user123',
        activeSessionId: 'test-session-id',
      },
      {
        $set: {
          refreshTokenHash: null,
          lastSessionActivity: null,
          activeSessionId: null,
        },
      },
    );
  });

  it('should not revoke a different session on logout', async () => {
    mockUserModel.updateOne.mockResolvedValue({
      acknowledged: true,
      matchedCount: 0,
      modifiedCount: 0,
    });

    await service.logout('user123', 'old-session-id');

    expect(mockUserModel.updateOne).toHaveBeenCalledWith(
      {
        _id: 'user123',
        activeSessionId: 'old-session-id',
      },
      {
        $set: {
          refreshTokenHash: null,
          lastSessionActivity: null,
          activeSessionId: null,
        },
      },
    );
  });

  it('should reject a session inactive for more than 30 minutes', async () => {
    mockJwtService.verifyAsync.mockResolvedValue({
      sub: 'user123',
      type: 'access',
      sid: 'test-session-id',
    });

    const inactiveUser = {
      _id: 'user123',
      status: 'active',
      activeSessionId: 'test-session-id',
      refreshTokenHash: 'stored-hash',
      lastSessionActivity: new Date(Date.now() - 31 * 60 * 1000),
    };

    mockUserModel.findById = jest.fn().mockReturnValue({
      select: jest.fn().mockResolvedValue(inactiveUser),
    });

    await expect(
      service.verifyAccessToken('mock-access-token'),
    ).rejects.toThrow('Session expired or invalid');
  });

  it('should accept a valid active session', async () => {
    mockJwtService.verifyAsync.mockResolvedValue({
      sub: 'user123',
      type: 'access',
      sid: 'test-session-id',
    });

    const activeUser = {
      _id: 'user123',
      status: 'active',
      activeSessionId: 'test-session-id',
      refreshTokenHash: 'stored-hash',
      lastSessionActivity: new Date(Date.now() - 5 * 60 * 1000),
    };

    mockUserModel.findById = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(activeUser),
      }),
    });
    mockUserModel.updateOne.mockResolvedValue({ matchedCount: 1 });

    await expect(
      service.verifyAccessToken('mock-access-token'),
    ).resolves.toEqual({
      userId: 'user123',
      sessionId: 'test-session-id',
    });

    // ACC-06: the request counts as activity, so the 30 minutes restart.
    expect(mockUserModel.updateOne).toHaveBeenCalledTimes(1);
    const [filter, update] = mockUserModel.updateOne.mock.calls[0];
    expect(filter).toEqual(
      expect.objectContaining({
        _id: 'user123',
        status: 'active',
        activeSessionId: 'test-session-id',
      }),
    );
    expect((update as { $set: { lastSessionActivity: Date } }).$set).toEqual({
      lastSessionActivity: expect.any(Date) as Date,
    });
  });

  it('should reject an access token from a previous session', async () => {
    mockJwtService.verifyAsync.mockResolvedValue({
      sub: 'user123',
      type: 'access',
      sid: 'old-session-id',
    });

    const user = {
      _id: 'user123',
      status: 'active',
      activeSessionId: 'new-session-id',
      refreshTokenHash: 'stored-hash',
      lastSessionActivity: new Date(),
    };

    mockUserModel.findById = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(user),
      }),
    });

    await expect(service.verifyAccessToken('old-access-token')).rejects.toThrow(
      'Session expired or invalid',
    );
  });

  it('should accept a valid refresh token', async () => {
    const refreshToken = 'valid-refresh-token';
    const refreshTokenHash = hashRefreshToken(refreshToken);

    mockJwtService.verifyAsync.mockResolvedValue({
      sub: 'user123',
      type: 'refresh',
      sid: 'test-session-id',
    });

    const activeUser = {
      _id: 'user123',
      status: 'active',
      activeSessionId: 'test-session-id',
      refreshTokenHash,
      lastSessionActivity: new Date(Date.now() - 5 * 60 * 1000),
    };

    mockUserModel.findById = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(activeUser),
      }),
    });

    await expect(service.verifyRefreshToken(refreshToken)).resolves.toEqual({
      userId: 'user123',
      sessionId: 'test-session-id',
    });
  });

  it('should reject a refresh token that does not match the stored hash', async () => {
    const storedHash = hashRefreshToken('correct-refresh-token');

    mockJwtService.verifyAsync.mockResolvedValue({
      sub: 'user123',
      type: 'refresh',
      sid: 'test-session-id',
    });

    const activeUser = {
      _id: 'user123',
      status: 'active',
      activeSessionId: 'test-session-id',
      refreshTokenHash: storedHash,
      lastSessionActivity: new Date(),
    };

    mockUserModel.findById = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(activeUser),
      }),
    });

    await expect(
      service.verifyRefreshToken('incorrect-refresh-token'),
    ).rejects.toThrow('Session expired or invalid');
  });
  it('should return the authenticated user information', async () => {
    const mockUser = {
      _id: 'user123',
      name: 'Sam',
      email: 'sam@example.com',
      role: 'user',
      status: 'active',
    };

    mockUserModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue(mockUser),
    });

    const result = await service.getAuthenticatedUser('user123');

    expect(mockUserModel.findById).toHaveBeenCalledWith('user123');

    expect(result).toEqual({
      id: 'user123',
      name: 'Sam',
      email: 'sam@example.com',
      role: 'user',
      status: 'active',
    });
  });
  it('should reject when the authenticated user does not exist', async () => {
    mockUserModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    await expect(
      service.getAuthenticatedUser('nonexistent-user'),
    ).rejects.toThrow('User not found or account is inactive');
  });
  it('should reject when the authenticated user is suspended', async () => {
    const mockUser = {
      _id: 'user123',
      name: 'Sam',
      email: 'sam@example.com',
      role: 'user',
      status: 'suspended',
    };

    mockUserModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue(mockUser),
    });

    await expect(service.getAuthenticatedUser('user123')).rejects.toThrow(
      'User not found or account is inactive',
    );
  });

  describe('ACC-08: Change Password', () => {
    const currentPassword = 'CurrentPassword123';
    const newPassword = 'NewPassword456';

    async function mockExistingUser() {
      const user = {
        _id: 'user123',
        status: 'active',
        passwordHash: await bcrypt.hash(currentPassword, 12),
        mustChangePassword: true,
      };

      mockUserModel.findById.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(user),
        }),
      });

      return user;
    }

    it('should change the password and invalidate the session', async () => {
      const user = await mockExistingUser();

      mockUserModel.updateOne.mockResolvedValue({
        acknowledged: true,
        matchedCount: 1,
        modifiedCount: 1,
      });

      const result = await service.changePassword('user123', {
        currentPassword,
        newPassword,
      });

      expect(result.message).toBe(
        'Password changed successfully. Please log in again.',
      );

      expect(mockUserModel.updateOne).toHaveBeenCalledTimes(1);

      const [filter, update] = mockUserModel.updateOne.mock.calls[0];

      expect(filter).toEqual({
        _id: 'user123',
        status: 'active',
        passwordHash: user.passwordHash,
      });

      const changes = update as {
        $set: {
          passwordHash: string;
          mustChangePassword: boolean;
          refreshTokenHash: null;
          activeSessionId: null;
          lastSessionActivity: null;
        };
      };

      const passwordMatches = await bcrypt.compare(
        newPassword,
        changes.$set.passwordHash,
      );

      expect(passwordMatches).toBe(true);

      expect(changes.$set.mustChangePassword).toBe(false);
      expect(changes.$set.refreshTokenHash).toBeNull();
      expect(changes.$set.activeSessionId).toBeNull();
      expect(changes.$set.lastSessionActivity).toBeNull();
    });

    it('should reject an incorrect current password', async () => {
      await mockExistingUser();

      await expect(
        service.changePassword('user123', {
          currentPassword: 'WrongPassword123',
          newPassword,
        }),
      ).rejects.toThrow('Current password is incorrect');

      expect(mockUserModel.updateOne).not.toHaveBeenCalled();
    });

    it('should reject a new password identical to the current password', async () => {
      await mockExistingUser();

      await expect(
        service.changePassword('user123', {
          currentPassword,
          newPassword: currentPassword,
        }),
      ).rejects.toThrow(
        'New password must be different from the current password',
      );

      expect(mockUserModel.updateOne).not.toHaveBeenCalled();
    });
  });
});
