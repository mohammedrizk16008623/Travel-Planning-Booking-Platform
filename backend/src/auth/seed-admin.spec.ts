import * as bcrypt from 'bcrypt';

/**
 * ACC-18: the admin seed script (backend/scripts/seed-admin.cjs).
 * Only its database calls are faked.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const seed = require('../../scripts/seed-admin.cjs') as {
  readAdminSettings(env: Record<string, string | undefined>): {
    name: string;
    email: string;
    password: string;
  };
  seedAdmin(
    users: unknown,
    settings: { name: string; email: string; password: string },
    hash?: (password: string) => Promise<string>,
  ): Promise<{ created: boolean }>;
};

describe('Admin seed (ACC-18)', () => {
  const env = {
    ADMIN_NAME: ' Site Admin ',
    ADMIN_EMAIL: ' Admin@Example.com ',
    ADMIN_PASSWORD: 'AdminPass123',
  };

  const fakeUsers = (existing: { role: string } | null) => ({
    findOne: jest.fn().mockResolvedValue(existing),
    insertOne: jest
      .fn<Promise<unknown>, [Record<string, unknown>]>()
      .mockResolvedValue({ acknowledged: true }),
  });

  it('cleans up the settings', () => {
    expect(seed.readAdminSettings(env)).toEqual({
      name: 'Site Admin',
      email: 'admin@example.com',
      password: 'AdminPass123',
    });
  });

  it.each([
    ['a missing name', { ...env, ADMIN_NAME: '' }, 'ADMIN_NAME'],
    ['a bad email', { ...env, ADMIN_EMAIL: 'admin' }, 'ADMIN_EMAIL'],
    ['a short password', { ...env, ADMIN_PASSWORD: 'Ab1' }, 'ADMIN_PASSWORD'],
    [
      'a password without a digit',
      { ...env, ADMIN_PASSWORD: 'Password' },
      'ADMIN_PASSWORD',
    ],
  ])('refuses %s', (_label, values, field) => {
    expect(() => seed.readAdminSettings(values)).toThrow(field);
  });

  it('creates an active admin with a bcrypt hash, never the plain password', async () => {
    const users = fakeUsers(null);

    await expect(
      seed.seedAdmin(users, seed.readAdminSettings(env), (p) =>
        bcrypt.hash(p, 4),
      ),
    ).resolves.toEqual({ created: true });

    const doc = users.insertOne.mock.calls[0][0];
    expect(doc).toMatchObject({
      name: 'Site Admin',
      email: 'admin@example.com',
      role: 'admin',
      status: 'active',
      mustChangePassword: false,
    });
    expect(JSON.stringify(doc)).not.toContain('AdminPass123');
    await expect(
      bcrypt.compare('AdminPass123', doc.passwordHash as string),
    ).resolves.toBe(true);
  });

  it('running it again changes nothing', async () => {
    const users = fakeUsers({ role: 'admin' });

    await expect(
      seed.seedAdmin(users, seed.readAdminSettings(env)),
    ).resolves.toEqual({ created: false });
    expect(users.insertOne).not.toHaveBeenCalled();
  });

  it('never promotes an existing non-admin account', async () => {
    const users = fakeUsers({ role: 'user' });

    await expect(
      seed.seedAdmin(users, seed.readAdminSettings(env)),
    ).rejects.toThrow('already registered as a user');
    expect(users.insertOne).not.toHaveBeenCalled();
  });
});
