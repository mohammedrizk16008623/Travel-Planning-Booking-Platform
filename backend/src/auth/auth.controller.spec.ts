import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import type { Response } from 'express';

describe('AuthController', () => {
  let controller: AuthController;

  const mockAuthService = {
    register: jest.fn(),
    login: jest.fn(),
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

  it('should clear the authentication cookie on logout', () => {
    const mockResponse = {
      clearCookie: jest.fn(),
    };

    const result = controller.logout(mockResponse as unknown as Response);

    expect(mockResponse.clearCookie).toHaveBeenCalledWith(
      'access_token',
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
      }),
    );

    expect(result).toEqual({
      message: 'Logout successful',
    });
  });
});
