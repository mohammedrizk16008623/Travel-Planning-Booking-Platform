import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import type { Request, Response } from 'express';
import { UnauthorizedException } from '@nestjs/common';

describe('AuthController', () => {
  let controller: AuthController;

  const mockAuthService = {
    register: jest.fn(),
    login: jest.fn(),
    verifyAccessToken: jest.fn(),
    verifyRefreshToken: jest.fn(),
    logout: jest.fn(),
    getAuthenticatedUser: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: mockAuthService,
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should set an HTTP-only cookie after successful login', async () => {
    const loginDto = {
      email: 'sam@example.com',
      password: 'CorrectPassword123',
    };

    const mockLoginResult = {
      message: 'Login successful',
      accessToken: 'mock-jwt-token',
      user: {
        id: 'user123',
        name: 'Sam',
        email: 'sam@example.com',
        role: 'user',
        status: 'active',
      },
    };

    const mockResponse = {
      cookie: jest.fn(),
    };

    mockAuthService.login.mockResolvedValue(mockLoginResult);

    const result = await controller.login(
      loginDto,
      mockResponse as unknown as Response,
    );

    expect(mockAuthService.login).toHaveBeenCalledWith(loginDto);

    expect(mockResponse.cookie).toHaveBeenCalledWith(
      'access_token',
      'mock-jwt-token',
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 60 * 60 * 1000,
        path: '/',
      }),
    );

    expect(result).toEqual({
      message: 'Login successful',
      user: mockLoginResult.user,
    });

    expect(result).not.toHaveProperty('accessToken');
  });

  it('should revoke the session and clear both cookies on logout', async () => {
    const mockRequest = {
      cookies: {
        access_token: 'valid-access-token',
        refresh_token: 'valid-refresh-token',
      },
    };

    const mockResponse = {
      clearCookie: jest.fn(),
    };

    mockAuthService.verifyAccessToken.mockResolvedValue({
      userId: 'user123',
      sessionId: 'test-session-id',
    });

    mockAuthService.logout.mockResolvedValue(undefined);

    const result = await controller.logout(
      mockRequest as unknown as Request,
      mockResponse as unknown as Response,
    );

    expect(mockAuthService.verifyAccessToken).toHaveBeenCalledWith(
      'valid-access-token',
    );

    expect(mockAuthService.logout).toHaveBeenCalledWith(
      'user123',
      'test-session-id',
    );

    expect(mockResponse.clearCookie).toHaveBeenCalledWith(
      'access_token',
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
      }),
    );

    expect(mockResponse.clearCookie).toHaveBeenCalledWith(
      'refresh_token',
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'lax',
        path: '/api/auth',
      }),
    );

    expect(result).toEqual({
      message: 'Logout successful',
    });
  });

  it('should log out using the refresh token when the access token has expired', async () => {
    const mockRequest = {
      cookies: {
        access_token: 'expired-access-token',
        refresh_token: 'valid-refresh-token',
      },
    };

    const mockResponse = {
      clearCookie: jest.fn(),
    };

    mockAuthService.verifyAccessToken.mockRejectedValue(
      new Error('Access token expired'),
    );

    mockAuthService.verifyRefreshToken.mockResolvedValue({
      userId: 'user123',
      sessionId: 'test-session-id',
    });

    mockAuthService.logout.mockResolvedValue(undefined);

    const result = await controller.logout(
      mockRequest as unknown as Request,
      mockResponse as unknown as Response,
    );

    expect(mockAuthService.verifyRefreshToken).toHaveBeenCalledWith(
      'valid-refresh-token',
    );

    expect(mockAuthService.logout).toHaveBeenCalledWith(
      'user123',
      'test-session-id',
    );

    expect(mockResponse.clearCookie).toHaveBeenCalledTimes(2);

    expect(result).toEqual({
      message: 'Logout successful',
    });
  });

  it('should clear both cookies when both tokens are invalid', async () => {
    const mockRequest = {
      cookies: {
        access_token: 'invalid-access-token',
        refresh_token: 'invalid-refresh-token',
      },
    };

    const mockResponse = {
      clearCookie: jest.fn(),
    };

    mockAuthService.verifyAccessToken.mockRejectedValue(
      new Error('Invalid access token'),
    );

    mockAuthService.verifyRefreshToken.mockRejectedValue(
      new Error('Invalid refresh token'),
    );

    const result = await controller.logout(
      mockRequest as unknown as Request,
      mockResponse as unknown as Response,
    );

    expect(mockAuthService.verifyAccessToken).toHaveBeenCalledWith(
      'invalid-access-token',
    );

    expect(mockAuthService.verifyRefreshToken).toHaveBeenCalledWith(
      'invalid-refresh-token',
    );

    expect(mockAuthService.logout).not.toHaveBeenCalled();

    expect(mockResponse.clearCookie).toHaveBeenCalledTimes(2);

    expect(result).toEqual({
      message: 'Logout successful',
    });
  });
  it('should return the authenticated user', async () => {
    const mockRequest = {
      cookies: {
        access_token: 'valid-access-token',
      },
    };

    const mockUser = {
      id: 'user123',
      name: 'Sam',
      email: 'sam@example.com',
      role: 'user',
      status: 'active',
    };

    mockAuthService.verifyAccessToken.mockResolvedValue({
      userId: 'user123',
      sessionId: 'test-session-id',
    });

    mockAuthService.getAuthenticatedUser.mockResolvedValue(mockUser);

    const result = await controller.getMe(mockRequest as unknown as Request);

    expect(mockAuthService.verifyAccessToken).toHaveBeenCalledWith(
      'valid-access-token',
    );

    expect(mockAuthService.getAuthenticatedUser).toHaveBeenCalledWith(
      'user123',
    );

    expect(result).toEqual(mockUser);
  });

  it('should reject requests without an access token', async () => {
    const mockRequest = {
      cookies: {},
    };

    await expect(
      controller.getMe(mockRequest as unknown as Request),
    ).rejects.toThrow(UnauthorizedException);

    expect(mockAuthService.verifyAccessToken).not.toHaveBeenCalled();
    expect(mockAuthService.getAuthenticatedUser).not.toHaveBeenCalled();
  });
});
