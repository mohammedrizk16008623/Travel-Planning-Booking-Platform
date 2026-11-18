import { Types } from 'mongoose';

/**
 * Test helper (used only by *.spec.ts files, never by application code).
 *
 * A small in-memory stand-in for a Mongoose model, evaluating the query
 * operators the flight booking code uses ($or, $in, $gt, $gte, $lt, $lte,
 * $ne, $elemMatch, array membership) the way MongoDB would, so tests check
 * real filtering instead of hand-written return values. It does NOT model
 * transactions or concurrent writes; those rely on MongoDB itself.
 */

type Doc = Record<string, unknown> & { _id: Types.ObjectId };
type Filter = Record<string, unknown>;

function clone<T>(value: T): T {
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (value instanceof Types.ObjectId) return value;
  if (Array.isArray(value)) return value.map(clone) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, clone(v)]),
    ) as T;
  }
  return value;
}

function comparable(value: unknown): unknown {
  if (value instanceof Date) return value.getTime();
  if (value instanceof Types.ObjectId) return value.toString();
  return value;
}

function equal(a: unknown, b: unknown): boolean {
  return comparable(a) === comparable(b);
}

function get(doc: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === 'object'
          ? (value as Record<string, unknown>)[key]
          : undefined,
      doc,
    );
}

function isOperatorObject(value: unknown): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === 'object' &&
    !(value instanceof Date) &&
    !(value instanceof Types.ObjectId) &&
    !Array.isArray(value) &&
    Object.keys(value).every((k) => k.startsWith('$'))
  );
}

function matchValue(actual: unknown, condition: unknown): boolean {
  if (isOperatorObject(condition)) {
    return Object.entries(condition).every(([op, arg]) => {
      const a = comparable(actual) as number;
      const b = comparable(arg) as number;
      switch (op) {
        case '$gt':
          return actual != null && a > b;
        case '$gte':
          return actual != null && a >= b;
        case '$lt':
          return actual != null && a < b;
        case '$lte':
          return actual != null && a <= b;
        case '$ne':
          return !equal(actual ?? null, arg);
        case '$in':
          return (arg as unknown[]).some((v) =>
            Array.isArray(actual)
              ? actual.some((x) => equal(x, v))
              : equal(actual, v),
          );
        case '$elemMatch':
          return (
            Array.isArray(actual) &&
            actual.some((item) => matches(item, arg as Filter))
          );
        default:
          throw new Error(`memory-model: unsupported operator ${op}`);
      }
    });
  }
  if (Array.isArray(actual) && !Array.isArray(condition)) {
    return actual.some((item) => equal(item, condition));
  }
  return equal(actual ?? null, condition);
}

export function matches(doc: unknown, filter: Filter): boolean {
  return Object.entries(filter).every(([key, condition]) => {
    if (key === '$or') {
      return (condition as Filter[]).some((f) => matches(doc, f));
    }
    return matchValue(get(doc, key), condition);
  });
}

function sortRows(rows: Doc[], sort: Record<string, 1 | -1>) {
  return [...rows].sort((x, y) => {
    for (const [key, dir] of Object.entries(sort)) {
      const a = comparable(get(x, key)) as number | string;
      const b = comparable(get(y, key)) as number | string;
      if (a < b) return -dir;
      if (a > b) return dir;
    }
    return 0;
  });
}

function query<T>(run: (opts: QueryOptions) => T) {
  const opts: QueryOptions = { sort: null, skip: 0, limit: Infinity };
  const q = {
    select: () => q,
    session: () => q,
    lean: () => q,
    sort: (s: Record<string, 1 | -1>) => ((opts.sort = s), q),
    skip: (n: number) => ((opts.skip = n), q),
    limit: (n: number) => ((opts.limit = n), q),
    exec: () => Promise.resolve(run(opts)),
    then: <R>(resolve: (value: T) => R, reject?: (e: unknown) => R) =>
      Promise.resolve()
        .then(() => run(opts))
        .then(resolve, reject),
  };
  return q;
}

interface QueryOptions {
  sort: Record<string, 1 | -1> | null;
  skip: number;
  limit: number;
}

function applySet(doc: Doc, update: Record<string, unknown>) {
  const set = (update.$set ?? update) as Record<string, unknown>;
  for (const [key, value] of Object.entries(set)) {
    // Dotted paths ("changes.0.refundStatus") set inside nested values.
    const path = key.split('.');
    const last = path.pop()!;
    let target: Record<string, unknown> = doc;
    for (const part of path) {
      if (!target[part] || typeof target[part] !== 'object') target[part] = {};
      target = target[part] as Record<string, unknown>;
    }
    target[last] = clone(value);
  }
}

export function memoryModel(defaults: Record<string, unknown> = {}) {
  let rows: Doc[] = [];
  let clock = Date.now();

  const withDocMethods = (doc: Doc) => ({
    ...clone(doc),
    toObject: () => clone(doc),
  });

  const model = {
    create: jest.fn((docs: Record<string, unknown>[]) => {
      const created = docs.map((input) => {
        const now = new Date(++clock);
        const doc = {
          ...clone(defaults),
          ...clone(input),
          _id: new Types.ObjectId(),
          createdAt: now,
          updatedAt: now,
        } as Doc;
        rows.push(doc);
        return withDocMethods(doc);
      });
      return Promise.resolve(created);
    }),
    find: jest.fn((filter: Filter) =>
      query((opts) => {
        let hit = rows.filter((row) => matches(row, filter));
        if (opts.sort) hit = sortRows(hit, opts.sort);
        return hit.slice(opts.skip, opts.skip + opts.limit).map(clone);
      }),
    ),
    findOne: jest.fn((filter: Filter) =>
      query(() => clone(rows.find((row) => matches(row, filter)) ?? null)),
    ),
    findById: jest.fn((id: Types.ObjectId | string) =>
      query(() => clone(rows.find((row) => equal(row._id, id)) ?? null)),
    ),
    countDocuments: jest.fn((filter: Filter) =>
      query(() => rows.filter((row) => matches(row, filter)).length),
    ),
    findOneAndUpdate: jest.fn(
      (filter: Filter, update: Record<string, unknown>) =>
        query(() => {
          const row = rows.find((r) => matches(r, filter));
          if (!row) return null;
          applySet(row, update);
          row.updatedAt = new Date();
          return clone(row);
        }),
    ),
    updateOne: jest.fn((filter: Filter, update: Record<string, unknown>) =>
      query(() => {
        const row = rows.find((r) => matches(r, filter));
        if (row) applySet(row, update);
        return { matchedCount: row ? 1 : 0, modifiedCount: row ? 1 : 0 };
      }),
    ),
    updateMany: jest.fn((filter: Filter, update: Record<string, unknown>) =>
      query(() => {
        const hit = rows.filter((r) => matches(r, filter));
        hit.forEach((row) => applySet(row, update));
        return { matchedCount: hit.length, modifiedCount: hit.length };
      }),
    ),
  };

  return {
    model,
    rows: () => rows,
    /** Changes a stored row directly (e.g. to make a hold expire). */
    patch: (id: string | Types.ObjectId, fields: Record<string, unknown>) => {
      const row = rows.find((r) => equal(r._id, id));
      if (!row) throw new Error('memory-model: no such row');
      Object.assign(row, clone(fields));
    },
    reset: () => {
      rows = [];
    },
  };
}

/** Fake connection: transaction(fn) just runs fn; lock writes are no-ops. */
export function memoryConnection() {
  const lockWrites: unknown[] = [];
  return {
    lockWrites,
    transaction: jest.fn(<T>(fn: (session: unknown) => Promise<T>) =>
      fn({ fake: 'session' }),
    ),
    collection: jest.fn(() => ({
      updateOne: jest.fn((filter: unknown, update: unknown) => {
        lockWrites.push({ filter, update });
        return Promise.resolve({ acknowledged: true });
      }),
    })),
  };
}
