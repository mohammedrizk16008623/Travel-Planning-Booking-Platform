import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { AuthService } from '../auth/auth.service';

describe('UsersController', () => {
  let controller: UsersController;

  const mockAuthService = {
    verifyAccessToken: jest.fn(),
  };

  const mockUsersService = {
    getMyProfile: jest.fn(),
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

  it('should return the authenticated user profile', async () => {
    const mockRequest = {
      cookies: {
        access_token: 'valid-access-token',
      },
    };

    const mockProfile = {
      id: 'user123',
      name: 'Sam',
      email: 'sam@example.com',
      role: 'user',
      status: 'active',
      phone: null,
      preferredCurrency: 'EGP',
    };

    mockAuthService.verifyAccessToken.mockResolvedValue({
      userId: 'user123',
      sessionId: 'test-session-id',
    });

    mockUsersService.getMyProfile.mockResolvedValue(mockProfile);

    const result = await controller.getMe(mockRequest as unknown as Request);

    expect(mockAuthService.verifyAccessToken).toHaveBeenCalledWith(
      'valid-access-token',
    );

    expect(mockUsersService.getMyProfile).toHaveBeenCalledWith('user123');

    expect(result).toEqual(mockProfile);
  });

  it('should reject requests without an access token', async () => {
    const mockRequest = {
      cookies: {},
    };

    await expect(
      controller.getMe(mockRequest as unknown as Request),
    ).rejects.toThrow(UnauthorizedException);

    expect(mockAuthService.verifyAccessToken).not.toHaveBeenCalled();

    expect(mockUsersService.getMyProfile).not.toHaveBeenCalled();
  });

  it('should reject invalid or expired access tokens', async () => {
    const mockRequest = {
      cookies: {
        access_token: 'invalid-access-token',
      },
    };

    mockAuthService.verifyAccessToken.mockRejectedValue(
      new UnauthorizedException('Session expired or invalid'),
    );

    await expect(
      controller.getMe(mockRequest as unknown as Request),
    ).rejects.toThrow(UnauthorizedException);

    expect(mockUsersService.getMyProfile).not.toHaveBeenCalled();
  });
});
