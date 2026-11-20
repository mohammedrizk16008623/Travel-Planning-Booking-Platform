import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { AuthService } from '../auth/auth.service';
import { AccountDeactivationService } from './account-deactivation.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

describe('UsersController', () => {
  let controller: UsersController;

  const mockAuthService = {
    verifyAccessToken: jest.fn(),
  };

  const mockUsersService = {
    updateMyProfile: jest.fn(),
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
        { provide: AccountDeactivationService, useValue: {} },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // ACC-09: Update authenticated user profile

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

  // ACC-11: Retrieve authenticated user profile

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

  // ACC-09: Reject update requests without an access token

  it('should reject profile updates without an access token', async () => {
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

  // ACC-11: Reject retrieval requests without an access token

  it('should reject profile retrieval without an access token', async () => {
    const mockRequest = {
      cookies: {},
    };

    await expect(
      controller.getMe(mockRequest as unknown as Request),
    ).rejects.toThrow(UnauthorizedException);

    expect(mockAuthService.verifyAccessToken).not.toHaveBeenCalled();
    expect(mockUsersService.getMyProfile).not.toHaveBeenCalled();
  });

  // ACC-09: Reject update requests with invalid or expired tokens

  it('should reject profile updates with invalid or expired access tokens', async () => {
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

  // ACC-11: Reject retrieval requests with invalid or expired tokens

  it('should reject profile retrieval with invalid or expired access tokens', async () => {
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
