import { JwtService } from '@nestjs/jwt';
import { Types } from 'mongoose';

import { mockQuery } from '../../itineraries/testing/mock-query';
import { UserRole, UserStatus } from '../../users/schemas/user.schema';

/**
 * Test helper (used only by *.spec.ts files, never by application code).
 *
 * A fake User model that the real AuthService (used by the shared
 * JwtAuthGuard and RolesGuard) accepts, plus a cookie builder that signs the
 * access_token cookie POST /api/auth/login would set.
 */
export interface TestUser {
  name: string;
  role: UserRole;
  status: UserStatus;
}

interface SessionState {
  activeSessionId: string;
  refreshTokenHash: string;
  lastSessionActivity: Date;
}

export function sessionUsers(users: Record<string, TestUser>) {
  const sessions = new Map<string, SessionState>();
  let counter = 0;

  const userModel = {
    findById: jest.fn((id: Types.ObjectId | string) => {
      const user = users[id.toString()];
      const session = sessions.get(id.toString());
      return mockQuery(
        user ? { _id: new Types.ObjectId(id), ...user, ...session } : null,
      );
    }),
    collection: { name: 'users' },
  };

  /** The access_token cookie POST /api/auth/login would set. */
  async function cookieFor(
    jwt: JwtService,
    userId: Types.ObjectId,
  ): Promise<string> {
    const key = userId.toString();
    let session = sessions.get(key);
    if (!session) {
      session = {
        activeSessionId: `test-session-${++counter}`,
        refreshTokenHash: 'hashed-refresh-token',
        lastSessionActivity: new Date(),
      };
      sessions.set(key, session);
    }
    const token = await jwt.signAsync({
      sub: key,
      email: 'x@example.com',
      role: users[key].role,
      type: 'access',
      sid: session.activeSessionId,
    });
    return `access_token=${token}`;
  }

  return { userModel, cookieFor, sessions };
}
