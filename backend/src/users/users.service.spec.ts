import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { UnauthorizedException } from '@nestjs/common';

import { UsersService } from './users.service';
import { User, UserStatus } from './schemas/user.schema';

describe('UsersService', () => {
  let service: UsersService;

  const mockUserModel = {
    findOneAndUpdate: jest.fn(),
  };

  const activeUser = {
    _id: 'user123',
    name: 'Sam Updated',
    email: 'sam@example.com',
    role: 'user',
    status: UserStatus.ACTIVE,
    phone: '+201012345678',
    preferredCurrency: 'USD',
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

  it('should update the authenticated user profile', async () => {
    mockUserModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(activeUser),
    });

    const result = await service.updateMyProfile('user123', {
      name: 'Sam Updated',
      phone: '+201012345678',
      preferredCurrency: 'USD',
    });

    expect(mockUserModel.findOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: 'user123',
        status: UserStatus.ACTIVE,
      },
      {
        $set: {
          name: 'Sam Updated',
          phone: '+201012345678',
          preferredCurrency: 'USD',
        },
      },
      {
        new: true,
        runValidators: true,
      },
    );

    expect(result).toEqual({
      id: 'user123',
      name: 'Sam Updated',
      email: 'sam@example.com',
      role: 'user',
      status: UserStatus.ACTIVE,
      phone: '+201012345678',
      preferredCurrency: 'USD',
    });
  });

  it('should allow clearing the phone number', async () => {
    mockUserModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue({
        ...activeUser,
        phone: null,
      }),
    });

    const result = await service.updateMyProfile('user123', {
      phone: null,
    });

    expect(mockUserModel.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: 'user123',
        status: UserStatus.ACTIVE,
      }),
      {
        $set: {
          phone: null,
        },
      },
      expect.any(Object),
    );

    expect(result.phone).toBeNull();
  });

  it('should trim the updated name', async () => {
    mockUserModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(activeUser),
    });

    await service.updateMyProfile('user123', {
      name: '  Sam Updated  ',
    });

    expect(mockUserModel.findOneAndUpdate).toHaveBeenCalledWith(
      expect.any(Object),
      {
        $set: {
          name: 'Sam Updated',
        },
      },
      expect.any(Object),
    );
  });

  it('should ignore restricted fields', async () => {
    mockUserModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(activeUser),
    });

    await service.updateMyProfile('user123', {
      name: 'Sam Updated',
      role: 'admin',
      status: 'suspended',
    } as Parameters<UsersService['updateMyProfile']>[1]);

    const calls = mockUserModel.findOneAndUpdate.mock.calls as unknown[][];
    const update = calls[0][1] as {
      $set: Record<string, unknown>;
    };

    expect(update.$set).toEqual({
      name: 'Sam Updated',
    });

    expect(update.$set).not.toHaveProperty('role');
    expect(update.$set).not.toHaveProperty('status');
  });

  it('should reject a nonexistent user', async () => {
    mockUserModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    await expect(
      service.updateMyProfile('nonexistent-user', {
        name: 'Sam Updated',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('should reject a suspended or deactivated user', async () => {
    mockUserModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    await expect(
      service.updateMyProfile('user123', {
        name: 'Sam Updated',
      }),
    ).rejects.toThrow(UnauthorizedException);

    expect(mockUserModel.findOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: 'user123',
        status: UserStatus.ACTIVE,
      },
      expect.any(Object),
      expect.any(Object),
    );
  });
});
