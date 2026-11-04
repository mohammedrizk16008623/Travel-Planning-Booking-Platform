import type { ClientSession } from 'mongoose';

/**
 * Test helper (used only by *.spec.ts files, never by application code).
 *
 * A stand-in for the Mongoose connection: `transaction(fn)` simply runs `fn`
 * with a recognisable fake session, so tests can check that the work was
 * done inside the transaction (the session was passed along) and what
 * happens when `fn` throws. Real commit/abort behaviour needs a real
 * replica set (MongoDB Atlas).
 */
export const FAKE_SESSION = { fake: 'session' } as unknown as ClientSession;

export function fakeConnection() {
  return {
    transaction: jest.fn(
      async <T>(fn: (session: ClientSession) => Promise<T>): Promise<T> =>
        fn(FAKE_SESSION),
    ),
  };
}
