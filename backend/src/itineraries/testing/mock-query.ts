/**
 * Test helper (used only by *.spec.ts files, never by application code).
 *
 * Imitates a Mongoose query: every chain method returns the same object and
 * exec() resolves to `result`, e.g. model.find().sort().lean().exec().
 */
export interface MockQuery<T> {
  select: jest.Mock<MockQuery<T>>;
  sort: jest.Mock<MockQuery<T>>;
  skip: jest.Mock<MockQuery<T>>;
  limit: jest.Mock<MockQuery<T>>;
  lean: jest.Mock<MockQuery<T>>;
  session: jest.Mock<MockQuery<T>>;
  collation: jest.Mock<MockQuery<T>>;
  exec: jest.Mock<Promise<T>>;
}

export function mockQuery<T>(result: T): MockQuery<T> {
  const q = {} as MockQuery<T>;
  q.select = jest.fn(() => q);
  q.sort = jest.fn(() => q);
  q.skip = jest.fn(() => q);
  q.limit = jest.fn(() => q);
  q.lean = jest.fn(() => q);
  q.session = jest.fn(() => q);
  q.collation = jest.fn(() => q);
  q.exec = jest.fn(() => Promise.resolve(result));
  return q;
}
