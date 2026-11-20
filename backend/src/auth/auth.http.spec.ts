import {
  ForbiddenException,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { App } from 'supertest/types';

import { AuthController } from './auth.controller';
import { AuthService, PASSWORD_CHANGE_REQUIRED } from './auth.service';

/**
 * ACC-06 / ACC-07a / ACC-13 / ACC-19 routes over HTTP with the real controller,
 * ValidationPipe and cookie handling (AuthService is faked).
 */
describe('Auth routes (HTTP)', () => {
  let app: INestApplication<App>;

  const authService = {
    login: jest.fn(),
    changeTemporaryPassword: jest.fn(),
    refreshSession: jest.fn(),
    verifyAccessToken: jest.fn(),
    getAuthenticatedUser: jest.fn(),
  };

  const tokens = { accessToken: 'new-access', refreshToken: 'new-refresh' };
  const user = { id: 'u1', name: 'Mona', email: 'm@x.com', role: 'user' };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: authService }],
    }).compile();

    app = moduleRef.createNestApplication();
    // Same global setup as src/main.ts.
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: false },
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.resetAllMocks();
  });

  const http = () => request(app.getHttpServer());
  const cookies = (res: request.Response): string[] =>
    ([] as string[]).concat(res.headers['set-cookie'] ?? []);

  function expectSessionCookies(res: request.Response, issued = true) {
    const setCookies = cookies(res);
    expect(setCookies).toHaveLength(2);
    const expected = [
      { name: 'access_token', token: tokens.accessToken, path: '/' },
      { name: 'refresh_token', token: tokens.refreshToken, path: '/api/auth' },
    ];
    for (const { name, token, path } of expected) {
      const cookie = setCookies.find((header) => header.startsWith(`${name}=`));
      const [value, ...attributes] = cookie?.split('; ') ?? [];
      expect(value).toBe(`${name}=${issued ? token : ''}`);
      expect(attributes).toEqual(
        expect.arrayContaining([
          `Path=${path}`,
          'HttpOnly',
          'Secure',
          'SameSite=Lax',
        ]),
      );
    }
  }

  describe('POST /api/auth/login', () => {
    it('sets secure session cookies and returns only the user and message (ACC-19)', async () => {
      authService.login.mockResolvedValue({
        message: 'Login successful',
        ...tokens,
        user,
      });

      const res = await http()
        .post('/api/auth/login')
        .send({ email: 'm@x.com', password: 'TestPass123' })
        .expect(201, { message: 'Login successful', user });

      expectSessionCookies(res);
    });

    it('a temporary password gets 403 PASSWORD_CHANGE_REQUIRED and no cookies', async () => {
      authService.login.mockRejectedValue(
        new ForbiddenException({
          statusCode: 403,
          code: PASSWORD_CHANGE_REQUIRED,
          message: 'You must set a new password',
        }),
      );

      const res = await http()
        .post('/api/auth/login')
        .send({ email: 'm@x.com', password: 'TempPass123' })
        .expect(403);

      expect(res.body).toMatchObject({ code: PASSWORD_CHANGE_REQUIRED });
      expect(cookies(res)).toEqual([]);
    });
  });

  describe('POST /api/auth/change-temporary-password', () => {
    const body = {
      email: 'm@x.com',
      temporaryPassword: 'TempPass123',
      newPassword: 'MyOwnPass456',
    };

    it('sets both session cookies (200)', async () => {
      authService.changeTemporaryPassword.mockResolvedValue({
        message: 'Password changed successfully',
        ...tokens,
        user,
      });

      const res = await http()
        .post('/api/auth/change-temporary-password')
        .send(body)
        .expect(200);

      expect(authService.changeTemporaryPassword).toHaveBeenCalledWith(body);
      expect(res.body).toEqual({
        message: 'Password changed successfully',
        user,
      });
      expectSessionCookies(res);
    });

    it.each([
      ['a weak new password', { ...body, newPassword: 'short1' }],
      [
        'a new password without a digit',
        { ...body, newPassword: 'NoDigitsHere' },
      ],
      [
        'a missing temporary password',
        { ...body, temporaryPassword: undefined },
      ],
      ['an invalid email', { ...body, email: 'nope' }],
      ['an unknown field', { ...body, role: 'admin' }],
    ])('rejects %s with 400', async (_label, payload) => {
      await http()
        .post('/api/auth/change-temporary-password')
        .send(payload)
        .expect(400);
      expect(authService.changeTemporaryPassword).not.toHaveBeenCalled();
    });
  });

  describe('POST /api/auth/refresh', () => {
    it('renews both cookies from the refresh_token cookie (200)', async () => {
      authService.refreshSession.mockResolvedValue(tokens);

      const res = await http()
        .post('/api/auth/refresh')
        .set('Cookie', 'refresh_token=old-refresh')
        .expect(200, { message: 'Session refreshed' });

      expect(authService.refreshSession).toHaveBeenCalledWith('old-refresh');
      expectSessionCookies(res);
    });

    it('without a refresh cookie is 401', async () => {
      await http().post('/api/auth/refresh').expect(401);
      expect(authService.refreshSession).not.toHaveBeenCalled();
    });

    it('a dead session is 401 and its cookies are cleared', async () => {
      authService.refreshSession.mockRejectedValue(
        new UnauthorizedException('Session expired or invalid'),
      );

      const res = await http()
        .post('/api/auth/refresh')
        .set('Cookie', 'refresh_token=old-refresh')
        .expect(401);

      expectSessionCookies(res, false);
    });
  });

  describe('GET /api/auth/me (ACC-19)', () => {
    it('uses the access cookie and returns a non-cacheable profile', async () => {
      authService.verifyAccessToken.mockResolvedValue({ userId: user.id });
      authService.getAuthenticatedUser.mockResolvedValue(user);

      await http()
        .get('/api/auth/me')
        .set('Cookie', 'access_token=new-access')
        .expect('Cache-Control', 'private, no-store')
        .expect(200, user);

      expect(authService.verifyAccessToken).toHaveBeenCalledWith('new-access');
      expect(authService.getAuthenticatedUser).toHaveBeenCalledWith(user.id);
    });

    it('requires an access cookie', async () => {
      await http().get('/api/auth/me').expect(401);

      expect(authService.verifyAccessToken).not.toHaveBeenCalled();
    });
  });
});
