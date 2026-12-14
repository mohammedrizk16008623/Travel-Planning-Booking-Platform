import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import { HydratedDocument, Model } from 'mongoose';

import { AccountActivityService } from '../account-activity/account-activity.service';
import { AccountActivityAction } from '../account-activity/schemas/account-activity.schema';
import { User, UserRole, UserStatus } from '../users/schemas/user.schema';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ChangeTemporaryPasswordDto } from './dto/change-temporary-password.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { EmailVerificationService } from './email-verification.service';

/** ACC-05: failed attempts allowed before the account is locked. */
export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
/** ACC-05: how long a locked account stays locked. */
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
/** ACC-06: a session with no authenticated request for this long expires. */
export const SESSION_INACTIVITY_LIMIT_MS = 30 * 60 * 1000;
/**
 * ACC-06: the last-activity time is written at most this often, so every
 * request does not cost a database write. The 30-minute limit is measured
 * from the last write, so a session may end up to one minute early, never
 * late.
 */
export const SESSION_ACTIVITY_WRITE_INTERVAL_MS = 60 * 1000;

/** ACC-07a / ACC-13: error code the frontend uses to show the new-password form. */
export const PASSWORD_CHANGE_REQUIRED = 'PASSWORD_CHANGE_REQUIRED';
export const EMAIL_VERIFICATION_REQUIRED = 'EMAIL_VERIFICATION_REQUIRED';

const LOCKED_MESSAGE = 'Account temporarily locked. Please try again later.';
const INVALID_CREDENTIALS = 'Invalid email or password';
const SESSION_INVALID = 'Session expired or invalid';

type UserWithSecrets = HydratedDocument<User>;

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
    private readonly jwtService: JwtService,
    private readonly verification: EmailVerificationService,
    private readonly activity: AccountActivityService,
  ) {}

  async register(registerDto: RegisterDto) {
    const normalizedEmail = registerDto.email.trim().toLowerCase();

    // Check whether this email is already registered.
    const existingUser = await this.userModel
      .findOne({ email: normalizedEmail })
      .exec();

    if (existingUser) {
      throw new ConflictException('Email is already registered');
    }

    // Hash the password before saving it.
    const passwordHash = await bcrypt.hash(registerDto.password, 12);
    const challenge = this.verification.createChallenge();

    try {
      // ACC-18: registration always creates a registered user, never an admin.
      const user = await this.userModel.create({
        name: registerDto.name.trim(),
        email: normalizedEmail,
        passwordHash,
        role: UserRole.USER,
        status: UserStatus.ACTIVE,
        termsAccepted: registerDto.termsAccepted,
        privacyAccepted: registerDto.privacyAccepted,
        ...challenge?.fields,
      });

      await this.activity.record(
        user._id,
        AccountActivityAction.ACCOUNT_REGISTERED,
      );
      const verificationEmailSent = challenge
        ? await this.verification.send(user.email, challenge.code)
        : undefined;

      return {
        message: 'Registration successful',
        ...(challenge && {
          emailVerificationRequired: true,
          verificationEmailSent,
        }),
        user: {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
          status: user.status,
        },
      };
    } catch (error) {
      // Handle duplicate emails even if two requests arrive together.
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code: unknown }).code === 11000
      ) {
        throw new ConflictException('Email is already registered');
      }

      throw error;
    }
  }

  /**
   * ACC-04 / ACC-05 / ACC-07a / ACC-13: log in with email and password.
   *
   * An account that still has a temporary password (set by an admin) gets
   * 403 PASSWORD_CHANGE_REQUIRED and NO session: it must first choose a new
   * password through changeTemporaryPassword(). So no request anywhere in the
   * system can run with a temporary password.
   */
  async login(loginDto: LoginDto) {
    const user = await this.checkCredentials(loginDto.email, loginDto.password);
    this.requireVerifiedEmail(user);

    if (user.mustChangePassword) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: PASSWORD_CHANGE_REQUIRED,
        message:
          'You must set a new password before you can log in. Use POST /api/auth/change-temporary-password.',
      });
    }

    const session = await this.startSession(user);

    return {
      message: 'Login successful',
      ...session,
      user: this.publicUser(user),
    };
  }

  async resendVerificationEmail(dto: LoginDto) {
    const user = await this.checkCredentials(dto.email, dto.password);
    if (user.emailVerificationPending) {
      await this.verification.resend(user._id, user.email);
    }
    return {
      message:
        'If your account still needs verification and the resend limit allows it, a new email will be sent.',
    };
  }

  /**
   * ACC-07a / ACC-13: the first login after an admin set a temporary
   * password. The temporary password is checked exactly like a login (it
   * counts towards the ACC-05 lockout), the new password replaces it, and the
   * user is logged in.
   */
  async changeTemporaryPassword(dto: ChangeTemporaryPasswordDto) {
    const user = await this.checkCredentials(dto.email, dto.temporaryPassword);
    this.requireVerifiedEmail(user);

    if (!user.mustChangePassword) {
      throw new BadRequestException(
        'This account does not have a temporary password. Use PATCH /api/auth/change-password instead.',
      );
    }

    if (dto.newPassword === dto.temporaryPassword) {
      throw new BadRequestException(
        'New password must be different from the temporary password',
      );
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, 12);

    // Only if nothing changed since the password was checked (for example a
    // second reset by an admin).
    const result = await this.userModel.updateOne(
      {
        _id: user._id,
        status: UserStatus.ACTIVE,
        passwordHash: user.passwordHash,
        mustChangePassword: true,
      },
      { $set: { passwordHash, mustChangePassword: false } },
    );

    if (result.matchedCount === 0) {
      throw new UnauthorizedException(
        'Password change failed. Please log in again.',
      );
    }

    await this.activity.record(
      user._id,
      AccountActivityAction.PASSWORD_CHANGED,
    );
    user.mustChangePassword = false;
    const session = await this.startSession(user);

    return {
      message: 'Password changed successfully',
      ...session,
      user: this.publicUser(user),
    };
  }

  /**
   * ACC-06: checks the access token and its server-side session, and records
   * the request as activity. A session with no authenticated request for 30
   * minutes is rejected.
   */
  async verifyAccessToken(
    token: string,
    options: { recordActivity?: boolean } = {},
  ): Promise<{ userId: string; sessionId: string }> {
    const { userId, sessionId } = await this.readToken(token, 'access');
    const user = await this.loadSessionUser(userId, sessionId);

    // ACC-06: a background poll (PassiveSession) does not count as activity
    if (options.recordActivity !== false) {
      await this.recordActivity(user, sessionId);
    }

    return { userId, sessionId };
  }

  /** ACC-06: checks a refresh token against the stored hash and session. */
  async verifyRefreshToken(
    token: string,
  ): Promise<{ userId: string; sessionId: string }> {
    const { userId, sessionId } = await this.readToken(token, 'refresh');
    const user = await this.loadSessionUser(userId, sessionId);

    if (!refreshTokenMatches(token, user.refreshTokenHash)) {
      throw new UnauthorizedException(SESSION_INVALID);
    }

    return { userId, sessionId };
  }

  /**
   * ACC-06 / ACC-19: issues a new access token and a new refresh token for
   * the same session. The old refresh token stops working (rotation), and
   * the session's inactivity timer restarts.
   */
  async refreshSession(refreshToken: string): Promise<IssuedSession> {
    const { userId, sessionId } = await this.readToken(refreshToken, 'refresh');
    const user = await this.loadSessionUser(userId, sessionId);

    if (!refreshTokenMatches(refreshToken, user.refreshTokenHash)) {
      throw new UnauthorizedException(SESSION_INVALID);
    }

    const tokens = await this.signTokens(user, sessionId);
    const refreshTokenHash = hashRefreshToken(tokens.refreshToken);

    // Only if this exact refresh token is still the current one: of two
    // simultaneous refreshes with the same token, only one succeeds.
    const result = await this.userModel.updateOne(
      {
        _id: user._id,
        status: UserStatus.ACTIVE,
        activeSessionId: sessionId,
        refreshTokenHash: user.refreshTokenHash,
        lastSessionActivity: { $gt: this.inactivityCutoff() },
      },
      { $set: { refreshTokenHash, lastSessionActivity: new Date() } },
    );

    if (result.matchedCount === 0) {
      throw new UnauthorizedException(SESSION_INVALID);
    }

    return tokens;
  }

  async getAuthenticatedUser(userId: string) {
    const user = await this.userModel.findById(userId).exec();

    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('User not found or account is inactive');
    }

    return {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
    };
  }

  async logout(userId: string, sessionId: string): Promise<void> {
    const result = await this.userModel.updateOne(
      {
        _id: userId,
        activeSessionId: sessionId,
      },
      {
        $set: {
          refreshTokenHash: null,
          lastSessionActivity: null,
          activeSessionId: null,
        },
      },
    );
    if (result.modifiedCount === 1) {
      await this.activity.record(userId, AccountActivityAction.LOGOUT);
    }
  }

  async changePassword(
    userId: string,
    changePasswordDto: ChangePasswordDto,
  ): Promise<{ message: string }> {
    const user = await this.userModel
      .findById(userId)
      .select('+passwordHash')
      .exec();

    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException(
        'Account is not active or does not exist',
      );
    }

    const currentPasswordMatches = await bcrypt.compare(
      changePasswordDto.currentPassword,
      user.passwordHash,
    );

    if (!currentPasswordMatches) {
      // 403, not 401: the session is valid, so the client must not treat a
      // mistyped password as an expired login (the same as deactivation).
      throw new ForbiddenException('Current password is incorrect');
    }

    const newPasswordMatches = await bcrypt.compare(
      changePasswordDto.newPassword,
      user.passwordHash,
    );

    if (newPasswordMatches) {
      throw new BadRequestException(
        'New password must be different from the current password',
      );
    }

    const passwordHash = await bcrypt.hash(changePasswordDto.newPassword, 12);

    const result = await this.userModel.updateOne(
      {
        _id: userId,
        status: UserStatus.ACTIVE,
        passwordHash: user.passwordHash,
      },
      {
        $set: {
          passwordHash,
          mustChangePassword: false,
          refreshTokenHash: null,
          activeSessionId: null,
          lastSessionActivity: null,
        },
      },
    );

    if (result.matchedCount === 0) {
      throw new UnauthorizedException(
        'Password change failed. Please sign in again.',
      );
    }

    await this.activity.record(userId, AccountActivityAction.PASSWORD_CHANGED);

    return {
      message: 'Password changed successfully. Please log in again.',
    };
  }

  /**
   * ACC-04 / ACC-05: checks an email and password, counting failures towards
   * the lockout. The password is checked BEFORE the account status is
   * revealed, so "Account suspended" is shown only to someone who knows the
   * password.
   */
  private async checkCredentials(
    rawEmail: string,
    password: string,
  ): Promise<UserWithSecrets> {
    const email = rawEmail.trim().toLowerCase();

    const user = await this.userModel
      .findOne({ email })
      .select('+passwordHash')
      .exec();

    if (!user) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    // Reject accounts temporarily locked after failed login attempts.
    if (user.lockUntil && user.lockUntil > new Date()) {
      throw new UnauthorizedException(LOCKED_MESSAGE);
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);

    if (!passwordMatches) {
      if (user.status !== UserStatus.ACTIVE) {
        // Nothing to lock: the account cannot log in anyway.
        throw new UnauthorizedException(INVALID_CREDENTIALS);
      }
      await this.recordFailedAttempt(user);
    }

    // Reject suspended or deactivated accounts.
    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException(
        user.status === UserStatus.SUSPENDED
          ? 'Account suspended'
          : 'Account is not active',
      );
    }

    // Reset failed attempts only if the account is still eligible for login.
    const resetResult = await this.userModel.updateOne(
      {
        _id: user._id,
        status: UserStatus.ACTIVE,
        $or: [{ lockUntil: null }, { lockUntil: { $lte: new Date() } }],
      },
      {
        $set: {
          failedLoginAttempts: 0,
          lockUntil: null,
        },
      },
    );

    if (resetResult.matchedCount === 0) {
      throw new UnauthorizedException(
        'Account temporarily locked or unavailable.',
      );
    }

    return user;
  }

  /**
   * ACC-05: counts a failed attempt atomically and locks the account for 15
   * minutes on the fifth consecutive one. Always throws.
   */
  private async recordFailedAttempt(user: UserWithSecrets): Promise<never> {
    const attemptTime = new Date();

    const updatedUser = await this.userModel.findOneAndUpdate(
      {
        _id: user._id,
        status: UserStatus.ACTIVE,
        $or: [{ lockUntil: null }, { lockUntil: { $lte: attemptTime } }],
      },
      [
        {
          $set: {
            failedLoginAttempts: {
              $add: [
                {
                  $cond: [
                    {
                      $and: [
                        { $ne: ['$lockUntil', null] },
                        { $lte: ['$lockUntil', attemptTime] },
                      ],
                    },
                    0,
                    { $ifNull: ['$failedLoginAttempts', 0] },
                  ],
                },
                1,
              ],
            },
          },
        },
        {
          $set: {
            lockUntil: {
              $cond: [
                {
                  $gte: ['$failedLoginAttempts', MAX_FAILED_LOGIN_ATTEMPTS],
                },
                new Date(attemptTime.getTime() + LOCKOUT_DURATION_MS),
                null,
              ],
            },
          },
        },
      ],
      { new: true, updatePipeline: true },
    );

    if (!updatedUser) {
      throw new UnauthorizedException(
        'Account temporarily locked or unavailable.',
      );
    }

    await this.activity.record(user._id, AccountActivityAction.LOGIN_FAILED);

    // ACC-05: the attempt that locks the account already shows the lockout.
    if (updatedUser.lockUntil && updatedUser.lockUntil > attemptTime) {
      await this.activity.record(
        user._id,
        AccountActivityAction.ACCOUNT_LOCKED,
      );
      throw new UnauthorizedException(LOCKED_MESSAGE);
    }

    throw new UnauthorizedException(INVALID_CREDENTIALS);
  }

  /** Starts a new session; any previous session of the account ends. */
  private async startSession(user: UserWithSecrets): Promise<IssuedSession> {
    const sessionId = randomUUID();
    const tokens = await this.signTokens(user, sessionId);
    const refreshTokenHash = hashRefreshToken(tokens.refreshToken);

    const sessionResult = await this.userModel.updateOne(
      {
        _id: user._id,
        status: UserStatus.ACTIVE,
      },
      {
        $set: {
          refreshTokenHash,
          lastSessionActivity: new Date(),
          activeSessionId: sessionId,
        },
      },
    );

    if (sessionResult.matchedCount === 0) {
      throw new UnauthorizedException('Account is no longer active');
    }

    await this.activity.record(user._id, AccountActivityAction.LOGIN_SUCCEEDED);
    return tokens;
  }

  private async signTokens(
    user: Pick<UserWithSecrets, '_id' | 'email' | 'role'>,
    sessionId: string,
  ): Promise<IssuedSession> {
    const accessToken = await this.jwtService.signAsync({
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
      type: 'access',
      sid: sessionId,
    });

    const refreshToken = await this.jwtService.signAsync(
      {
        sub: user._id.toString(),
        type: 'refresh',
        sid: sessionId,
        // Makes every refresh token unique, even two issued in one second.
        jti: randomUUID(),
      },
      {
        expiresIn: '7d',
      },
    );

    return { accessToken, refreshToken };
  }

  /** Verifies the JWT and its type; any problem is a plain 401. */
  private async readToken(
    token: string,
    type: 'access' | 'refresh',
  ): Promise<{ userId: string; sessionId: string }> {
    let payload: { sub?: unknown; type?: unknown; sid?: unknown };

    try {
      payload = await this.jwtService.verifyAsync(token);
    } catch {
      throw new UnauthorizedException(SESSION_INVALID);
    }

    if (
      typeof payload.sub !== 'string' ||
      !payload.sub ||
      payload.type !== type ||
      typeof payload.sid !== 'string' ||
      !payload.sid
    ) {
      throw new UnauthorizedException(SESSION_INVALID);
    }

    return { userId: payload.sub, sessionId: payload.sid };
  }

  /**
   * Loads the account behind a token and checks that the token's session is
   * still the account's current, unexpired session.
   */
  private async loadSessionUser(
    userId: string,
    sessionId: string,
  ): Promise<UserWithSecrets> {
    let user: UserWithSecrets | null;

    try {
      user = await this.userModel
        .findById(userId)
        .select('+refreshTokenHash +activeSessionId')
        .exec();
    } catch {
      throw new UnauthorizedException(SESSION_INVALID);
    }

    if (
      !user ||
      user.status !== UserStatus.ACTIVE ||
      user.emailVerificationPending === true ||
      user.mustChangePassword === true ||
      !user.refreshTokenHash ||
      !user.activeSessionId ||
      user.activeSessionId !== sessionId ||
      !user.lastSessionActivity ||
      new Date(user.lastSessionActivity) <= this.inactivityCutoff()
    ) {
      throw new UnauthorizedException(SESSION_INVALID);
    }

    return user;
  }

  /**
   * ACC-06: this request counts as activity, so the 30 minutes start again.
   * The write is skipped when the last one is less than a minute old.
   */
  private async recordActivity(
    user: UserWithSecrets,
    sessionId: string,
  ): Promise<void> {
    const last = new Date(user.lastSessionActivity!).getTime();

    if (Date.now() - last < SESSION_ACTIVITY_WRITE_INTERVAL_MS) {
      return;
    }

    // Atomic: a session that was logged out, replaced or expired in the
    // meantime cannot be revived.
    const result = await this.userModel.updateOne(
      {
        _id: user._id,
        status: UserStatus.ACTIVE,
        activeSessionId: sessionId,
        lastSessionActivity: { $gt: this.inactivityCutoff() },
      },
      { $set: { lastSessionActivity: new Date() } },
    );

    if (result.matchedCount === 0) {
      throw new UnauthorizedException(SESSION_INVALID);
    }
  }

  private inactivityCutoff(): Date {
    return new Date(Date.now() - SESSION_INACTIVITY_LIMIT_MS);
  }

  private requireVerifiedEmail(user: UserWithSecrets): void {
    if (user.emailVerificationPending) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: EMAIL_VERIFICATION_REQUIRED,
        message: 'Verify your email address before you log in.',
      });
    }
  }

  private publicUser(user: UserWithSecrets) {
    return {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
    };
  }
}

/**
 * Refresh tokens are stored as a SHA-256 hash. Not bcrypt: bcrypt only
 * reads the first 72 bytes, and every refresh token of a user starts with
 * the same 72 bytes (JWT header and user id), so bcrypt could not tell an
 * old refresh token from the current one. A token is long and random, so a
 * plain fast hash is the standard choice (passwords still use bcrypt).
 */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function refreshTokenMatches(
  token: string,
  storedHash: string | null,
): boolean {
  if (!storedHash) return false;
  const expected = Buffer.from(storedHash, 'utf8');
  const actual = Buffer.from(hashRefreshToken(token), 'utf8');
  // Constant-time comparison.
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
