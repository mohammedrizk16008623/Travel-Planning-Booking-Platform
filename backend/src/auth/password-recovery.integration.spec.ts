import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import cookieParser from 'cookie-parser';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Model } from 'mongoose';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AccountActivityModule } from '../account-activity/account-activity.module';
import { AccountActivityService } from '../account-activity/account-activity.service';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { UsersModule } from '../users/users.module';
import { AuthModule } from './auth.module';
import { MailService } from './mail.service';
import { PasswordRecoveryService } from './password-recovery.service';

const mockSendMail = jest.fn<
  Promise<void>,
  [{ to: string; subject: string; text: string }]
>();

jest.mock('nodemailer', () => ({
  createTransport: () => ({ sendMail: mockSendMail }),
}));

describe('Forgotten-password recovery by email (ACC-07)', () => {
  jest.setTimeout(30_000);

  let mongo: MongoMemoryServer;
  let app: INestApplication<App>;
  let users: Model<User>;
  const email = 'traveller@example.test';
  const password = 'Travels123';
  const newPassword = 'Brand4NewPass';

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        MongooseModule.forRoot(mongo.getUri()),
        AccountActivityModule,
        AuthModule,
        UsersModule,
      ],
    })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          JWT_SECRET: 'test-only-password-recovery-secret',
          SMTP_URL: 'smtps://smtp.example.test',
          SMTP_FROM: 'accounts@example.test',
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
  const forgot = (address: string) =>
    http().post('/api/auth/forgot-password').send({ email: address });
  const reset = (token: string, password: string) =>
    http()
      .post('/api/auth/reset-password')
      .send({ token, newPassword: password });
  const login = (password: string) =>
    http().post('/api/auth/login').send({ email, password });

  async function createAccount(status = UserStatus.ACTIVE) {
    return users.create({
      name: 'Test Traveller',
      email,
      passwordHash: await bcrypt.hash(password, 4),
      role: UserRole.USER,
      status,
      termsAccepted: true,
      privacyAccepted: true,
    });
  }

  function emailedCode() {
    const mail = mockSendMail.mock.lastCall?.[0];
    const code = mail?.text.match(/[a-f0-9]{64}/)?.[0];
    if (!code) throw new Error('Reset email missing its code');
    return code;
  }

  it('emails a code to an active account and answers unknown emails the same way', async () => {
    await createAccount();

    const known = await forgot('Traveller@Example.test').expect(202);
    expect(mockSendMail).toHaveBeenCalledTimes(1);
    expect(mockSendMail.mock.lastCall?.[0]).toMatchObject({
      to: email,
      subject: 'Reset your travel account password',
    });

    const unknown = await forgot('nobody@example.test').expect(202);
    expect(unknown.body).toEqual(known.body);
    expect(mockSendMail).toHaveBeenCalledTimes(1);

    // Only a hash of the code is stored.
    const stored = await users
      .findOne({ email })
      .select('+passwordResetTokenHash')
      .lean();
    expect(stored?.passwordResetTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(stored?.passwordResetTokenHash).not.toBe(emailedCode());
  });

  it('resets the password once, ends sessions and lets the new password log in', async () => {
    await createAccount();
    const session = await login(password).expect(201);
    const cookie = (session.headers['set-cookie'] as unknown as string[])
      .find((value) => value.startsWith('access_token='))!
      .split(';')[0];

    await forgot(email).expect(202);
    const code = emailedCode();

    await reset(code, newPassword).expect(200);
    await reset(code, 'Another123').expect(400);

    await http().get('/api/auth/me').set('Cookie', cookie).expect(401);
    await login(password).expect(401);
    await login(newPassword).expect(201);
  });

  it('clears a login lockout', async () => {
    await createAccount();
    await users.updateOne(
      { email },
      { failedLoginAttempts: 5, lockUntil: new Date(Date.now() + 60_000) },
    );

    await forgot(email).expect(202);
    await reset(emailedCode(), newPassword).expect(200);

    await login(newPassword).expect(201);
  });

  it('rejects an expired code, a weak password and the same password', async () => {
    await createAccount();
    await forgot(email).expect(202);
    const code = emailedCode();

    await reset(code, 'short1').expect(400);
    await reset(code, 'lettersonly').expect(400);
    await reset(code, password).expect(400);
    await reset('not-a-code', newPassword).expect(400);

    await users.updateOne(
      { email },
      { passwordResetExpiresAt: new Date(Date.now() - 1) },
    );
    await reset(code, newPassword).expect(400);
    await login(password).expect(201);
  });

  it('sends at most one email a minute and none to a suspended account', async () => {
    await createAccount();
    await forgot(email).expect(202);
    await forgot(email).expect(202);
    expect(mockSendMail).toHaveBeenCalledTimes(1);

    await users.deleteMany({});
    mockSendMail.mockClear();
    await createAccount(UserStatus.SUSPENDED);
    await forgot(email).expect(202);
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  it('a newer code replaces the older one', async () => {
    await createAccount();
    await forgot(email).expect(202);
    const first = emailedCode();
    await users.updateOne(
      { email },
      { passwordResetIssuedAt: new Date(Date.now() - 61_000) },
    );
    await forgot(email).expect(202);
    const second = emailedCode();

    await reset(first, newPassword).expect(400);
    await reset(second, newPassword).expect(200);
  });

  it('is 503 when email is not configured', async () => {
    const recovery = new PasswordRecoveryService(
      users,
      new MailService(new ConfigService({})),
      {} as AccountActivityService,
    );
    await expect(recovery.requestReset(email)).rejects.toMatchObject({
      status: 503,
    });
  });

  it('verifies an email by link too (ACC-02, GET /api/auth/verify-email)', async () => {
    await http()
      .post('/api/auth/register')
      .send({
        name: 'New Traveller',
        email,
        password,
        termsAccepted: true,
        privacyAccepted: true,
      })
      .expect(201);
    const code = emailedCode();

    await http()
      .get('/api/auth/verify-email')
      .query({ token: code })
      .expect(200);
    await http()
      .get('/api/auth/verify-email')
      .query({ token: code })
      .expect(400);
    await login(password).expect(201);
  });
});
