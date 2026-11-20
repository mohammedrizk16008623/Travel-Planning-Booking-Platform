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
 * ACC-06 / ACC-07a / ACC-13 routes over HTTP with the real controller,
 * ValidationPipe and cookie handling (AuthService is faked).
 */
describe('Auth routes (HTTP)', () => {
  let app: INestApplication<App>;

  const authService = {
    login: jest.fn(),
    changeTemporaryPassword: jest.fn(),
    refreshSession: jest.fn(),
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

  describe('POST /api/auth/login', () => {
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
      const set = cookies(res).join('\n');
      expect(set).toMatch(/access_token=new-access;.*HttpOnly/);
      expect(set).toMatch(/refresh_token=new-refresh;.*Path=\/api\/auth/);
      // The tokens never appear in the JSON body (ACC-19).
      expect(JSON.stringify(res.body)).not.toContain('new-access');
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
        .expect(200);

      expect(authService.refreshSession).toHaveBeenCalledWith('old-refresh');
      const set = cookies(res).join('\n');
      expect(set).toContain('access_token=new-access');
      expect(set).toContain('refresh_token=new-refresh');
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

      const set = cookies(res).join('\n');
      expect(set).toMatch(/access_token=;/);
      expect(set).toMatch(/refresh_token=;/);
    });
  });
});
