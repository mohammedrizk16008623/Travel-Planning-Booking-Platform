import { UnauthorizedException } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { User, UserStatus } from './schemas/user.schema';
import { UsersService } from './users.service';

describe('UsersService ACC-12: Delete My Account', () => {
  const userId = '507f1f77bcf86cd799439011';

  const userModel = {
    findOneAndUpdate: jest.fn(),
  };

  let service: UsersService;

  beforeEach(async () => {
    jest.resetAllMocks();

    const module = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getModelToken(User.name),
          useValue: userModel,
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  it('soft-deletes an active account', async () => {
    userModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        _id: userId,
        status: UserStatus.DEACTIVATED,
      }),
    });

    const result = await service.deleteMyAccount(userId);

    expect(result).toEqual({
      message: 'Account deactivated successfully',
    });

    expect(userModel.findOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: userId,
        status: UserStatus.ACTIVE,
      },
      {
        $set: {
          status: UserStatus.DEACTIVATED,
          refreshTokenHash: null,
          activeSessionId: null,
          lastSessionActivity: null,
          failedLoginAttempts: 0,
          lockUntil: null,
        },
      },
      {
        new: true,
        runValidators: true,
      },
    );
  });

  it('rejects deletion when the account does not exist', async () => {
    userModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    await expect(service.deleteMyAccount(userId)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects repeated deletion of an inactive account', async () => {
    userModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    await expect(service.deleteMyAccount(userId)).rejects.toThrow(
      'User not found or account is inactive',
    );
  });

  it('preserves the user record instead of permanently deleting it', async () => {
    userModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        _id: userId,
        status: UserStatus.DEACTIVATED,
      }),
    });

    await service.deleteMyAccount(userId);

    expect(userModel.findOneAndUpdate).toHaveBeenCalledTimes(1);
    expect(userModel.findOneAndUpdate).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Object),
      expect.any(Object),
    );
  });

  it('clears authentication sessions and login restrictions', async () => {
    userModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        _id: userId,
        status: UserStatus.DEACTIVATED,
      }),
    });

    await service.deleteMyAccount(userId);

    const calls: unknown = userModel.findOneAndUpdate.mock.calls;

    const update = (
      calls as Array<[unknown, { $set: Record<string, unknown> }, unknown]>
    )[0][1];

    expect(update.$set.refreshTokenHash).toBeNull();
    expect(update.$set.activeSessionId).toBeNull();
    expect(update.$set.lastSessionActivity).toBeNull();
    expect(update.$set.failedLoginAttempts).toBe(0);
    expect(update.$set.lockUntil).toBeNull();
  });
});
