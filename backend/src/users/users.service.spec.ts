import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { UnauthorizedException } from '@nestjs/common';

import { UsersService } from './users.service';
import { User, UserStatus } from './schemas/user.schema';

describe('UsersService', () => {
  let service: UsersService;

  const mockUserModel = {
    findById: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getModelToken(User.name),
          useValue: mockUserModel,
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should return the authenticated user profile', async () => {
    const mockUser = {
      _id: 'user123',
      name: 'Sam',
      email: 'sam@example.com',
      role: 'user',
      status: UserStatus.ACTIVE,
      phone: null,
      preferredCurrency: 'EGP',
    };

    mockUserModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue(mockUser),
    });

    const result = await service.getMyProfile('user123');

    expect(mockUserModel.findById).toHaveBeenCalledWith('user123');

    expect(result).toEqual({
      id: 'user123',
      name: 'Sam',
      email: 'sam@example.com',
      role: 'user',
      status: UserStatus.ACTIVE,
      phone: null,
      preferredCurrency: 'EGP',
    });
  });

  it('should reject a nonexistent user', async () => {
    mockUserModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    await expect(service.getMyProfile('nonexistent-user')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('should reject a suspended user', async () => {
    const mockUser = {
      _id: 'user123',
      status: UserStatus.SUSPENDED,
    };

    mockUserModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue(mockUser),
    });

    await expect(service.getMyProfile('user123')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('should reject a deactivated user', async () => {
    const mockUser = {
      _id: 'user123',
      status: UserStatus.DEACTIVATED,
    };

    mockUserModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue(mockUser),
    });

    await expect(service.getMyProfile('user123')).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
