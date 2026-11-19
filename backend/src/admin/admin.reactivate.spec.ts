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

describe('AdminService ACC-16: Reactivate Account', () => {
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
    await expect(
      service.reactivateAccount(targetId, ''),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects non-administrator users', async () => {
    userModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        ...admin,
        role: UserRole.USER,
      }),
    });

    await expect(
      service.reactivateAccount(targetId, 'token'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects invalid account IDs', async () => {
    await expect(
      service.reactivateAccount('invalid-id', 'token'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns 404 when the target account does not exist', async () => {
    userModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    userModel.findById.mockImplementation((id: string) => ({
      exec: jest.fn().mockResolvedValue(id === adminId ? admin : null),
    }));

    await expect(
      service.reactivateAccount(targetId, 'token'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects accounts that are already active', async () => {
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
              status: UserStatus.ACTIVE,
            },
      ),
    }));

    await expect(
      service.reactivateAccount(targetId, 'token'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects attempts to reactivate administrator accounts', async () => {
    userModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    userModel.findById.mockImplementation((id: string) => ({
      exec: jest.fn().mockResolvedValue(
        id === adminId
          ? admin
          : {
              _id: targetId,
              role: UserRole.ADMIN,
              status: UserStatus.SUSPENDED,
            },
      ),
    }));

    await expect(
      service.reactivateAccount(targetId, 'token'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('reactivates a suspended account and clears login lockout', async () => {
    const reactivatedUser = {
      _id: { toString: () => targetId },
      name: 'Test User',
      email: 'test@example.com',
      role: UserRole.USER,
      status: UserStatus.ACTIVE,
    };

    userModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(reactivatedUser),
    });

    const result = await service.reactivateAccount(targetId, 'token');

    expect(userModel.findOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: targetId,
        role: { $ne: UserRole.ADMIN },
        status: UserStatus.SUSPENDED,
      },
      {
        $set: {
          status: UserStatus.ACTIVE,
          failedLoginAttempts: 0,
          lockUntil: null,
        },
      },
      { new: true },
    );

    expect(result.message).toBe('Account reactivated successfully');
    expect(result.account.id).toBe(targetId);
    expect(result.account.status).toBe(UserStatus.ACTIVE);
    expect(result.account).not.toHaveProperty('passwordHash');
    expect(result.account).not.toHaveProperty('refreshTokenHash');
  });
});
