import {
  ConflictException,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { App } from 'supertest/types';

import { AuthService } from '../auth/auth.service';
import { AccountDeactivationService } from './account-deactivation.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

/** ACC-12: DELETE /api/users/me over HTTP (services faked). */
describe('DELETE /api/users/me (HTTP)', () => {
  let app: INestApplication<App>;

  const authService = { verifyAccessToken: jest.fn() };
  const deactivation = { deactivate: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        { provide: AuthService, useValue: authService },
        { provide: UsersService, useValue: {} },
        { provide: AccountDeactivationService, useValue: deactivation },
      ],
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
    authService.verifyAccessToken.mockResolvedValue({
      userId: 'u1',
      sessionId: 's1',
    });
  });

  const deactivate = () =>
    request(app.getHttpServer())
      .delete('/api/users/me')
      .set('Cookie', 'access_token=t; refresh_token=r');

  it('deactivates with the password and clears both cookies (200)', async () => {
    deactivation.deactivate.mockResolvedValue({
      message: 'Your account has been deactivated',
    });

    const res = await deactivate()
      .send({ password: 'Password123' })
      .expect(200);

    expect(deactivation.deactivate).toHaveBeenCalledWith('u1', 'Password123');
    const set = ([] as string[])
      .concat(res.headers['set-cookie'] ?? [])
      .join('\n');
    expect(set).toMatch(/access_token=;.*Path=\//);
    expect(set).toMatch(/refresh_token=;.*Path=\/api\/auth/);
  });

  it.each([
    ['no password', {}],
    ['an empty password', { password: '' }],
    ['a numeric password', { password: 12345678 }],
    ['an unknown field', { password: 'Password123', force: true }],
  ])('rejects %s with 400', async (_label, body) => {
    await deactivate().send(body).expect(400);
    expect(deactivation.deactivate).not.toHaveBeenCalled();
  });

  it('without login is 401', async () => {
    await request(app.getHttpServer())
      .delete('/api/users/me')
      .send({ password: 'Password123' })
      .expect(401);
  });

  it('an expired session is 401', async () => {
    authService.verifyAccessToken.mockRejectedValue(
      new UnauthorizedException('Session expired or invalid'),
    );
    await deactivate().send({ password: 'Password123' }).expect(401);
    expect(deactivation.deactivate).not.toHaveBeenCalled();
  });

  it('upcoming bookings: 409 and the cookies are kept', async () => {
    deactivation.deactivate.mockRejectedValue(
      new ConflictException('You have upcoming confirmed bookings'),
    );

    const res = await deactivate()
      .send({ password: 'Password123' })
      .expect(409);
    expect(res.headers['set-cookie']).toBeUndefined();
  });
});
