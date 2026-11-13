import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { CreateModeratorDto, ModeratorRole } from './dto/create-moderator.dto';
import { getModelToken, getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { AuthService } from '../auth/auth.service';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { AdminService } from './admin.service';
import { Hotel } from '../hotels/schemas/hotel.schema';

const adminId = '507f1f77bcf86cd799439011';
const targetId = '507f1f77bcf86cd799439012';

describe('AdminService ACC-07a', () => {
  const model = {
    findById: jest.fn(),
    findOne: jest.fn(),
    updateOne: jest.fn(),
    create: jest.fn(),
  };

  const hotelModel = {
    findById: jest.fn(),
    updateOne: jest.fn(),
  };

  const dbSession = {
    withTransaction: jest.fn(async (callback: () => Promise<void>) =>
      callback(),
    ),
    endSession: jest.fn().mockResolvedValue(undefined),
  };

  const connection = {
    startSession: jest.fn().mockResolvedValue(dbSession),
  };

  const auth = { verifyAccessToken: jest.fn() };
  let service: AdminService;

  beforeEach(async () => {
    jest.resetAllMocks();
    dbSession.withTransaction.mockImplementation(
      async (callback: () => Promise<void>) => callback(),
    );
    const module = await Test.createTestingModule({
      providers: [
        AdminService,
        { provide: getModelToken(User.name), useValue: model },
        { provide: AuthService, useValue: auth },
        { provide: getModelToken(Hotel.name), useValue: hotelModel },
        { provide: getConnectionToken(), useValue: connection },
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
  describe('ACC-13: Create Moderator', () => {
    const dto: CreateModeratorDto = {
      name: 'Test Moderator',
      email: 'moderator@example.com',
      role: ModeratorRole.HOTEL_MODERATOR,
      providerId: '507f1f77bcf86cd799439013',
      temporaryPassword: 'Temporary123!',
    };

    it('rejects missing authentication', async () => {
      await expect(service.createModerator(dto, '')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('rejects non-admin accounts', async () => {
      model.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          role: UserRole.USER,
          status: UserStatus.ACTIVE,
        }),
      });

      await expect(
        service.createModerator(dto, 'token'),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejects duplicate moderator emails', async () => {
      model.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: targetId }),
      });

      await expect(
        service.createModerator(dto, 'token'),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('rejects hotels that already have a moderator', async () => {
      model.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      hotelModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          moderatorId: targetId,
        }),
      });

      await expect(
        service.createModerator(dto, 'token'),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('creates a hotel moderator with a hashed temporary password', async () => {
      model.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      hotelModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          moderatorId: null,
        }),
      });

      model.create.mockResolvedValue([{ _id: { toString: () => targetId } }]);

      hotelModel.updateOne.mockResolvedValue({
        matchedCount: 1,
      });

      connection.startSession.mockResolvedValue(dbSession);

      const result = await service.createModerator(dto, 'token');

      expect(result.message).toBe('Hotel moderator created successfully');
      expect(result.moderator.mustChangePassword).toBe(true);
      expect(result.moderator.role).toBe(UserRole.HOTEL_MODERATOR);

      expect(model.create).toHaveBeenCalledTimes(1);

      const [createdUsers] = model.create.mock.calls[0] as [
        Array<{
          passwordHash: string;
          mustChangePassword: boolean;
          role: UserRole;
        }>,
      ];

      expect(createdUsers[0].mustChangePassword).toBe(true);
      expect(createdUsers[0].role).toBe(UserRole.HOTEL_MODERATOR);

      expect(
        await bcrypt.compare(
          dto.temporaryPassword,
          createdUsers[0].passwordHash,
        ),
      ).toBe(true);

      expect(hotelModel.updateOne).toHaveBeenCalledTimes(1);
      expect(dbSession.withTransaction).toHaveBeenCalledTimes(1);
      expect(dbSession.endSession).toHaveBeenCalledTimes(1);
    });
  });
});
