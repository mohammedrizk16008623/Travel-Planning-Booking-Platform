import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { AuthService } from '../auth/auth.service';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { AdminService } from './admin.service';

const adminId = '507f1f77bcf86cd799439011';
const targetId = '507f1f77bcf86cd799439012';

describe('AdminService ACC-07a', () => {
  const model = {
    findById: jest.fn(),
    findOne: jest.fn(),
    updateOne: jest.fn(),
  };
  const auth = { verifyAccessToken: jest.fn() };
  let service: AdminService;

  beforeEach(async () => {
    jest.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        AdminService,
        { provide: getModelToken(User.name), useValue: model },
        { provide: AuthService, useValue: auth },
      ],
    }).compile();
    service = module.get(AdminService);
    auth.verifyAccessToken.mockResolvedValue({
      userId: adminId,
      sessionId: 'sid',
    });
    model.findById.mockReturnValue({
      exec: jest
        .fn()
        .mockResolvedValue({ role: UserRole.ADMIN, status: UserStatus.ACTIVE }),
    });
    model.findOne.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        _id: { toString: () => targetId },
        role: UserRole.USER,
      }),
    });
    model.updateOne.mockResolvedValue({ matchedCount: 1 });
  });

  it('rejects missing authentication', async () => {
    await expect(
      service.resetUserPassword(targetId, ''),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
  it('rejects non-admin accounts', async () => {
    model.findById.mockReturnValue({
      exec: jest
        .fn()
        .mockResolvedValue({ role: UserRole.USER, status: UserStatus.ACTIVE }),
    });
    await expect(
      service.resetUserPassword(targetId, 'token'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('rejects malformed IDs', async () => {
    await expect(
      service.resetUserPassword('invalid', 'token'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
  it('rejects missing target', async () => {
    model.findOne.mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });
    await expect(
      service.resetUserPassword(targetId, 'token'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
  it('hashes password, forces change and invalidates sessions', async () => {
    const result = await service.resetUserPassword(targetId, 'token');
    expect(result.temporaryPassword).toMatch(/^(?=.*[A-Za-z])(?=.*\d).{8,}$/);
    expect(model.updateOne).toHaveBeenCalledTimes(1);
    const calls = model.updateOne.mock.calls as unknown as Array<
      [unknown, { $set: Record<string, unknown> }]
    >;

    const update = calls[0][1];
    expect(update.$set.mustChangePassword).toBe(true);
    expect(update.$set.activeSessionId).toBeNull();
    expect(update.$set.refreshTokenHash).toBeNull();
    expect(update.$set.passwordHash).not.toBe(result.temporaryPassword);
    expect(
      await bcrypt.compare(
        result.temporaryPassword,
        update.$set.passwordHash as string,
      ),
    ).toBe(true);
  });
});
