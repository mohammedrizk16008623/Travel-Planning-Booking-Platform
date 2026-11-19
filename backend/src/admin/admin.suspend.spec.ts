import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { AuthService } from '../auth/auth.service';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { AdminService } from './admin.service';

describe('AdminService ACC-15: Suspend Account', () => {
  const adminId = '507f1f77bcf86cd799439011';
  const targetId = '507f1f77bcf86cd799439012';

  const admin = {
    _id: adminId,
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
  };

  const userModel = {
    findById: jest.fn(),
    findOneAndUpdate: jest.fn(),
  };

  const authService = {
    verifyAccessToken: jest.fn(),
  };

  let service: AdminService;

  beforeEach(async () => {
    jest.resetAllMocks();

    const module = await Test.createTestingModule({
      providers: [
        AdminService,
        { provide: getModelToken(User.name), useValue: userModel },
        { provide: AuthService, useValue: authService },
      ],
    }).compile();

    service = module.get(AdminService);

    authService.verifyAccessToken.mockResolvedValue({
      userId: adminId,
    });

    userModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue(admin),
    });
  });

  it('rejects requests without authentication', async () => {
    await expect(service.suspendAccount(targetId, '')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects non-administrator users', async () => {
    userModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        ...admin,
        role: UserRole.USER,
      }),
    });

    await expect(
      service.suspendAccount(targetId, 'token'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects invalid account IDs', async () => {
    await expect(
      service.suspendAccount('invalid-id', 'token'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('prevents administrators from suspending themselves', async () => {
    await expect(
      service.suspendAccount(adminId, 'token'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('returns 404 when the target account does not exist', async () => {
    userModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    userModel.findById.mockImplementation((id: string) => ({
      exec: jest.fn().mockResolvedValue(id === adminId ? admin : null),
    }));

    await expect(
      service.suspendAccount(targetId, 'token'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects accounts that are already suspended', async () => {
    userModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    userModel.findById.mockImplementation((id: string) => ({
      exec: jest.fn().mockResolvedValue(
        id === adminId
          ? admin
          : {
              _id: targetId,
              role: UserRole.USER,
              status: UserStatus.SUSPENDED,
            },
      ),
    }));

    await expect(
      service.suspendAccount(targetId, 'token'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('suspends an active account and invalidates its session', async () => {
    const suspendedUser = {
      _id: { toString: () => targetId },
      name: 'Test User',
      email: 'test@example.com',
      role: UserRole.USER,
      status: UserStatus.SUSPENDED,
    };

    userModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(suspendedUser),
    });

    const result = await service.suspendAccount(targetId, 'token');

    expect(userModel.findOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: targetId,
        role: { $ne: UserRole.ADMIN },
        status: UserStatus.ACTIVE,
      },
      {
        $set: {
          status: UserStatus.SUSPENDED,
          refreshTokenHash: null,
          activeSessionId: null,
          lastSessionActivity: null,
        },
      },
      { new: true },
    );

    expect(result.message).toBe('Account suspended successfully');
    expect(result.account.status).toBe(UserStatus.SUSPENDED);
    expect(result.account.id).toBe(targetId);
    expect(result.account).not.toHaveProperty('passwordHash');
    expect(result.account).not.toHaveProperty('refreshTokenHash');
  });
});
