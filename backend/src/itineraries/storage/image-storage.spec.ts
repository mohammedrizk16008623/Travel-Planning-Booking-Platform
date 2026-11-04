import { ConfigService } from '@nestjs/config';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { detectImageType } from './image-signature';
import { GIF_HEADER, JPG_HEADER, PNG_HEADER } from '../testing/image-fixtures';
import { ImageStorageService } from './image-storage.service';

describe('detectImageType (GEN-08: JPG/PNG only, by content)', () => {
  it('recognises PNG and JPG from their first bytes', () => {
    expect(detectImageType(Buffer.concat([PNG_HEADER, Buffer.alloc(10)]))).toBe(
      'image/png',
    );
    expect(detectImageType(Buffer.concat([JPG_HEADER, Buffer.alloc(10)]))).toBe(
      'image/jpeg',
    );
  });

  it.each([
    ['a GIF (even if it was named .png)', GIF_HEADER],
    ['plain text', Buffer.from('hello world')],
    ['an empty buffer', Buffer.alloc(0)],
    ['a truncated PNG header', PNG_HEADER.subarray(0, 4)],
  ])('rejects %s', (_label, buffer) => {
    expect(detectImageType(buffer)).toBeNull();
  });
});

describe('ImageStorageService (real files in a temporary folder)', () => {
  let dir: string;
  let storage: ImageStorageService;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'itn-uploads-'));
    storage = new ImageStorageService({
      get: () => dir,
    } as unknown as ConfigService);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('saves under a random server-generated name and reads it back', async () => {
    const bytes = Buffer.concat([PNG_HEADER, Buffer.from('pixels')]);
    const name = await storage.save(bytes, 'image/png');

    expect(name).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(existsSync(join(dir, 'activities', name))).toBe(true);

    const opened = await storage.open(name);
    expect(opened?.mimeType).toBe('image/png');
    const chunks: Buffer[] = [];
    for await (const chunk of opened!.stream) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).equals(bytes)).toBe(true);
  });

  it('never opens names that are not server-generated (path traversal)', async () => {
    // A real file outside the activities folder that an attacker might target.
    writeFileSync(join(dir, 'secret.txt'), 'secret');

    for (const name of [
      '../secret.txt',
      '..%2Fsecret.txt',
      'secret.txt',
      '/etc/passwd',
      '3f9a0000-0000-0000-0000-000000000000.gif',
    ]) {
      expect(await storage.open(name)).toBeNull();
    }
  });

  it('returns null for a well-formed name that does not exist', async () => {
    expect(
      await storage.open('3f9a0000-0000-4000-8000-000000000000.jpg'),
    ).toBeNull();
  });

  it('removes files, ignoring missing ones and refusing unsafe names', async () => {
    const name = await storage.save(JPG_HEADER, 'image/jpeg');
    writeFileSync(join(dir, 'keep.txt'), 'keep');

    await storage.remove([
      name,
      '3f9a0000-0000-4000-8000-000000000000.jpg', // missing: no error
      '../keep.txt', // unsafe: ignored
    ]);

    expect(readdirSync(join(dir, 'activities'))).toEqual([]);
    expect(existsSync(join(dir, 'keep.txt'))).toBe(true);
  });

  it('duplicate() copies a file under a NEW random name (ITN-21 clones)', async () => {
    const original = await storage.save(PNG_HEADER, 'image/png');

    const copy = await storage.duplicate(original);

    expect(copy).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(copy).not.toBe(original);
    expect(readdirSync(join(dir, 'activities')).sort()).toEqual(
      [original, copy].sort(),
    );
    // Independent: deleting the original keeps the copy.
    await storage.remove([original]);
    expect(existsSync(join(dir, 'activities', copy!))).toBe(true);
    expect(existsSync(join(dir, 'activities', original))).toBe(false);
  });

  it('duplicate() returns null for a missing file or an unsafe name', async () => {
    expect(
      await storage.duplicate('3f9a0000-0000-4000-8000-000000000000.jpg'),
    ).toBeNull();
    expect(await storage.duplicate('../secret.txt')).toBeNull();
  });
});
