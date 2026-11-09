import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { AuthService } from '../auth/auth.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

describe('UsersController', () => {
  let controller: UsersController;

  const mockAuthService = {
    verifyAccessToken: jest.fn(),
  };

  const mockUsersService = {
    updateMyProfile: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        {
          provide: AuthService,
          useValue: mockAuthService,
        },
        {
          provide: UsersService,
          useValue: mockUsersService,
        },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should update the authenticated user profile', async () => {
    const mockRequest = {
      cookies: {
        access_token: 'valid-access-token',
      },
    };

    const updateDto: UpdateProfileDto = {
      name: 'Sam Updated',
      phone: '+201012345678',
      preferredCurrency: 'USD',
    };

    const updatedProfile = {
      id: 'user123',
      name: 'Sam Updated',
      email: 'sam@example.com',
      role: 'user',
      status: 'active',
      phone: '+201012345678',
      preferredCurrency: 'USD',
    };

    mockAuthService.verifyAccessToken.mockResolvedValue({
      userId: 'user123',
      sessionId: 'test-session-id',
    });

    mockUsersService.updateMyProfile.mockResolvedValue(updatedProfile);

    const result = await controller.updateMe(
      mockRequest as unknown as Request,
      updateDto,
    );

    expect(mockAuthService.verifyAccessToken).toHaveBeenCalledWith(
      'valid-access-token',
    );

    expect(mockUsersService.updateMyProfile).toHaveBeenCalledWith(
      'user123',
      updateDto,
    );

    expect(result).toEqual(updatedProfile);
  });

  it('should reject requests without an access token', async () => {
    const mockRequest = {
      cookies: {},
    };

    const updateDto: UpdateProfileDto = {
      name: 'Unauthorized Update',
    };

    await expect(
      controller.updateMe(mockRequest as unknown as Request, updateDto),
    ).rejects.toThrow(UnauthorizedException);

    expect(mockAuthService.verifyAccessToken).not.toHaveBeenCalled();

    expect(mockUsersService.updateMyProfile).not.toHaveBeenCalled();
  });

  it('should reject invalid or expired access tokens', async () => {
    const mockRequest = {
      cookies: {
        access_token: 'invalid-access-token',
      },
    };

    const updateDto: UpdateProfileDto = {
      name: 'Unauthorized Update',
    };

    mockAuthService.verifyAccessToken.mockRejectedValue(
      new UnauthorizedException('Session expired or invalid'),
    );

    await expect(
      controller.updateMe(mockRequest as unknown as Request, updateDto),
    ).rejects.toThrow(UnauthorizedException);

    expect(mockUsersService.updateMyProfile).not.toHaveBeenCalled();
  });
});
