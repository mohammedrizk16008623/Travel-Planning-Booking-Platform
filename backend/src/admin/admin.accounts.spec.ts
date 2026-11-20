import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { AuthService } from '../auth/auth.service';
import { Hotel } from '../hotels/schemas/hotel.schema';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { AdminService } from './admin.service';

describe('AdminService ACC-14', () => {
  const userModel = {
    findById: jest.fn(),
    find: jest.fn(),
    countDocuments: jest.fn(),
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
        { provide: getModelToken(Hotel.name), useValue: {} },
        { provide: getConnectionToken(), useValue: {} },
      ],
    }).compile();

    service = module.get(AdminService);

    authService.verifyAccessToken.mockResolvedValue({
      userId: '507f1f77bcf86cd799439011',
    });

    userModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      }),
    });
  });

  it('rejects missing authentication', async () => {
    await expect(service.listAccounts({}, '')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects non-admin users', async () => {
    userModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
      }),
    });

    await expect(service.listAccounts({}, 'token')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('rejects invalid pagination', async () => {
    await expect(
      service.listAccounts({ page: '0' }, 'token'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('only accepts pages of ten accounts', async () => {
    await expect(
      service.listAccounts({ page: '1', limit: '11' }, 'token'),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects invalid role and status filters', async () => {
    await expect(
      service.listAccounts({ role: 'invalid' }, 'token'),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.listAccounts({ status: 'invalid' }, 'token'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lists accounts with pagination and safe fields', async () => {
    const accountId = '507f1f77bcf86cd799439012';

    const account = {
      _id: { toString: () => accountId },
      name: 'Test User',
      email: 'test@example.com',
      role: UserRole.USER,
      status: UserStatus.ACTIVE,
      createdAt: new Date('2026-11-01'),
    };

    const exec = jest.fn().mockResolvedValue([account]);

    const query = {
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec,
    };

    userModel.find.mockReturnValue(query);

    userModel.countDocuments.mockReturnValue({
      exec: jest.fn().mockResolvedValue(1),
    });

    const result = await service.listAccounts(
      { page: '1', limit: '10', search: 'test' },
      'token',
    );

    expect(result.data).toHaveLength(1);
    expect(result.data[0].id).toBe(accountId);
    expect(result.pagination.total).toBe(1);
    expect(result.pagination.totalPages).toBe(1);

    expect(query.select).toHaveBeenCalledWith(
      'name email role status createdAt',
    );

    expect(query.skip).toHaveBeenCalledWith(0);
    expect(query.limit).toHaveBeenCalledWith(10);

    expect(result.data[0]).not.toHaveProperty('passwordHash');
    expect(result.data[0]).not.toHaveProperty('refreshTokenHash');
  });
});
