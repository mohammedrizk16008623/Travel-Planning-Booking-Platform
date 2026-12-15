import { createHash } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import cookieParser from 'cookie-parser';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model, Types } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AccountActivityModule } from '../account-activity/account-activity.module';
import { AdminController } from '../admin/admin.controller';
import { AdminService } from '../admin/admin.service';
import { AdminNamesService } from '../admin/admin-names.service';
import { AuditLogsService } from '../admin/audit-logs.service';
import { AuditLog, AuditLogSchema } from '../admin/schemas/audit-log.schema';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { UsersModule } from '../users/users.module';
import { AuthModule } from './auth.module';

const mockSendMail = jest.fn<Promise<void>, [{ to: string; text: string }]>();

jest.mock('nodemailer', () => ({
  createTransport: () => ({ sendMail: mockSendMail }),
}));

describe('Account verification (ACC-02) and activity history', () => {
  jest.setTimeout(30_000);

  let mongo: MongoMemoryServer;
  let app: INestApplication<App>;
  let users: Model<User>;
  const email = 'traveler@example.test';
  const password = 'Travels123';
  const otherEmail = 'another-traveler@example.test';
  const adminEmail = 'admin@example.test';

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        MongooseModule.forRoot(mongo.getUri()),
        MongooseModule.forFeature([
          { name: AuditLog.name, schema: AuditLogSchema },
        ]),
        AccountActivityModule,
        AuthModule,
        UsersModule,
      ],
      controllers: [AdminController],
      providers: [
        AdminService,
        AuditLogsService,
        // Names in the admin lists: not what this suite is about
        { provide: AdminNamesService, useValue: {} },
      ],
    })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          JWT_SECRET: 'test-only-account-features-secret',
          SMTP_URL: 'smtps://smtp.example.test',
          SMTP_FROM: 'verify@example.test',
        }),
      )
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    users = app.get<Model<User>>(getModelToken(User.name));
  });

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    mockSendMail.mockReset().mockResolvedValue(undefined);
    await users.deleteMany({});
  });

  const http = () => request(app.getHttpServer());
  const register = () =>
    http().post('/api/auth/register').send({
      name: 'Test Traveler',
      email,
      password,
      termsAccepted: true,
      privacyAccepted: true,
    });
  const verify = (token: string) =>
    http().post('/api/auth/verify-email').send({ token });
  const signIn = (email: string, password: string) =>
    http().post('/api/auth/login').send({ email, password });
  const resend = (password: string) =>
    http().post('/api/auth/resend-verification').send({ email, password });

  function lastEmailedCode() {
    const mail = mockSendMail.mock.lastCall?.[0];
    const code = mail?.text.match(/[a-f0-9]{64}/)?.[0];
    if (!code) throw new Error('Verification email missing its code');
    return code;
  }

  async function accessCookie(email: string) {
    const response = await signIn(email, password).expect(201);
    const cookies = response.headers['set-cookie'] as unknown as string[];
    const access = cookies.find((value) => value.startsWith('access_token='));
    if (!access) throw new Error('Login response missing the access cookie');
    return access.split(';')[0];
  }

  async function createExistingAccount(email: string, role: UserRole) {
    return users.create({
      name: 'Existing Account',
      email,
      passwordHash: await bcrypt.hash(password, 4),
      status: UserStatus.ACTIVE,
      role,
      termsAccepted: true,
      privacyAccepted: true,
    });
  }

  it('emails a hashed, single-use code and prevents sessions while verification is pending', async () => {
    const response = await register().expect(201);
    expect(response.body).toMatchObject({
      emailVerificationRequired: true,
      verificationEmailSent: true,
      user: { email },
    });
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: email }),
    );
    const code = lastEmailedCode();
    expect(response.text).not.toContain(code);

    const account = await users
      .findOne({ email })
      .select('+emailVerificationTokenHash')
      .orFail();
    expect(account.emailVerificationTokenHash).toBe(
      createHash('sha256').update(code).digest('hex'),
    );
    const blocked = await signIn(email, password).expect(403);
    expect(blocked.body).toMatchObject({ code: 'EMAIL_VERIFICATION_REQUIRED' });
    expect(blocked.headers['set-cookie']).toBeUndefined();

    await users.updateOne({ _id: account._id }, { mustChangePassword: true });
    const temporaryPassword = await http()
      .post('/api/auth/change-temporary-password')
      .send({
        email,
        temporaryPassword: password,
        newPassword: 'NewTravels123',
      })
      .expect(403);
    expect(temporaryPassword.body).toMatchObject({
      code: 'EMAIL_VERIFICATION_REQUIRED',
    });
    expect(temporaryPassword.headers['set-cookie']).toBeUndefined();
    await users.updateOne({ _id: account._id }, { mustChangePassword: false });

    const attempts = await Promise.all([verify(code), verify(code)]);
    expect(attempts.map((attempt) => attempt.status).sort()).toEqual([
      200, 400,
    ]);
    const verified = await users
      .findById(account._id)
      .select('+emailVerificationTokenHash')
      .orFail();
    expect(verified.emailVerifiedAt).toBeInstanceOf(Date);
    expect(verified.emailVerificationTokenHash).toBeUndefined();
    await signIn(email, password).expect(201);
  });

  it('rejects expired codes and rotates them once per cooldown for the account holder', async () => {
    await register().expect(201);
    const originalCode = lastEmailedCode();

    await resend(password).expect(202);
    await resend('WrongPassword123').expect(401);
    expect(mockSendMail).toHaveBeenCalledTimes(1);

    const expired = new Date(Date.now() - 120_000);
    await users.updateOne(
      { email },
      {
        emailVerificationExpiresAt: expired,
        emailVerificationIssuedAt: expired,
      },
    );
    await verify(originalCode).expect(400);

    await Promise.all([
      resend(password).expect(202),
      resend(password).expect(202),
    ]);
    expect(mockSendMail).toHaveBeenCalledTimes(2);
    const newCode = lastEmailedCode();
    expect(newCode).not.toBe(originalCode);
    await verify(originalCode).expect(400);
    await verify(newCode).expect(200);
  });

  it('keeps the previous valid code when a resend fails', async () => {
    await register().expect(201);
    const originalCode = lastEmailedCode();
    await users.updateOne(
      { email },
      { emailVerificationIssuedAt: new Date(Date.now() - 120_000) },
    );
    mockSendMail.mockRejectedValueOnce(new Error('SMTP unavailable'));

    await resend(password).expect(503);
    await verify(lastEmailedCode()).expect(400);
    await verify(originalCode).expect(200);
  });

  it('allows a resend after initial email delivery fails', async () => {
    mockSendMail.mockRejectedValueOnce(new Error('SMTP unavailable'));
    const response = await register().expect(201);
    expect(response.body).toMatchObject({
      emailVerificationRequired: true,
      verificationEmailSent: false,
    });
    await signIn(email, password).expect(403);
    await users.updateOne(
      { email },
      { emailVerificationIssuedAt: new Date(Date.now() - 120_000) },
    );

    await resend(password).expect(202);
    await verify(lastEmailedCode()).expect(200);
    await signIn(email, password).expect(201);
  });

  it('records account activity with pagination and protects other accounts’ history', async () => {
    const traveler = await createExistingAccount(email, UserRole.USER);
    const other = await createExistingAccount(otherEmail, UserRole.USER);
    const admin = await createExistingAccount(adminEmail, UserRole.ADMIN);
    const otherHistory = `/api/admin/accounts/${other.id}/activity`;
    const travelerHistory = `/api/admin/accounts/${traveler.id}/activity`;

    await signIn(email, 'WrongPassword123').expect(401);
    const travelerCookie = await accessCookie(email);
    await http()
      .patch('/api/users/me')
      .set('Cookie', travelerCookie)
      .send({ name: 'Updated Traveler' })
      .expect(200);
    await accessCookie(otherEmail);

    await http().get('/api/users/me/activity').expect(401);
    await http().get(otherHistory).set('Cookie', travelerCookie).expect(403);
    const own = await http()
      .get('/api/users/me/activity')
      .set('Cookie', travelerCookie)
      .expect('Cache-Control', 'private, no-store')
      .expect(200);
    expect(own.body).toMatchObject({
      data: [
        { action: 'PROFILE_UPDATED' },
        { action: 'LOGIN_SUCCEEDED' },
        { action: 'LOGIN_FAILED' },
      ],
      pagination: { total: 3 },
    });

    const adminCookie = await accessCookie(adminEmail);
    await http()
      .post(`/api/admin/users/${traveler.id}/reset-password`)
      .set('Cookie', adminCookie)
      .expect(200);
    const filtered = await http()
      .get(travelerHistory)
      .query({ action: 'PASSWORD_RESET', limit: 10 })
      .set('Cookie', adminCookie)
      .expect(200);
    expect(filtered.body).toMatchObject({
      data: [{ action: 'PASSWORD_RESET', actorId: admin.id }],
      pagination: { page: 1, limit: 10, total: 1 },
    });
    expect(filtered.text).not.toContain('temporaryPassword');
    await http()
      .get(otherHistory)
      .query({ page: 0 })
      .set('Cookie', adminCookie)
      .expect(400);
    const missingAccountId = new Types.ObjectId().toHexString();
    await http()
      .get(`/api/admin/accounts/${missingAccountId}/activity`)
      .set('Cookie', adminCookie)
      .expect(404);
  });

  it('publishes the verification and activity routes in Swagger', () => {
    const config = new DocumentBuilder().addCookieAuth('access_token').build();
    const { paths } = SwaggerModule.createDocument(app, config);
    expect(paths['/api/auth/verify-email']?.post?.requestBody).toBeDefined();
    expect(paths['/api/auth/resend-verification']?.post).toBeDefined();
    expect(paths['/api/users/me/activity']?.get?.parameters).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'action' })]),
    );
    expect(paths['/api/admin/accounts/{id}/activity']?.get).toBeDefined();
  });
});
