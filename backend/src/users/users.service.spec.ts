import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ReferenceDataService } from '../itineraries/reference-data.service';

import { AccountActivityService } from '../account-activity/account-activity.service';
import { UsersService } from './users.service';
import { User, UserStatus } from './schemas/user.schema';

describe('UsersService', () => {
  let service: UsersService;

  const mockUserModel = {
    findById: jest.fn(),
    findOneAndUpdate: jest.fn(),
  };
  const assertSupportedCurrency = jest.fn((currency: string) => {
    if (!['EGP', 'USD'].includes(currency)) {
      return Promise.reject(new BadRequestException('Unsupported currency'));
    }
    return Promise.resolve();
  });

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
        { provide: AccountActivityService, useValue: { record: jest.fn() } },
        {
          provide: ReferenceDataService,
          useValue: { assertSupportedCurrency },
        },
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

  // ACC-09: Update authenticated user profile

  it('rejects an unsupported currency before saving the profile', async () => {
    await expect(
      service.updateMyProfile('user123', { preferredCurrency: 'ZZZ' }),
    ).rejects.toThrow(BadRequestException);
    expect(mockUserModel.findOneAndUpdate).not.toHaveBeenCalled();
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

  it('should reject a nonexistent user when updating', async () => {
    mockUserModel.findOneAndUpdate.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    await expect(
      service.updateMyProfile('nonexistent-user', {
        name: 'Sam Updated',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('should reject a suspended or deactivated user when updating', async () => {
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

  // ACC-11: Retrieve authenticated user profile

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

  it('should reject a nonexistent user when retrieving', async () => {
    mockUserModel.findById.mockReturnValue({
      exec: jest.fn().mockResolvedValue(null),
    });

    await expect(service.getMyProfile('nonexistent-user')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('should reject a suspended user when retrieving', async () => {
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

  it('should reject a deactivated user when retrieving', async () => {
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
