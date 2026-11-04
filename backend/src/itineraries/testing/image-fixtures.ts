/**
 * Test helper (used only by *.spec.ts files, never by application code).
 * The first bytes ("magic bytes") of real image formats.
 */
export const PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
export const JPG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
export const GIF_HEADER = Buffer.from('GIF89a', 'ascii');

/** A buffer of exactly `size` bytes that starts like a real PNG. */
export function pngOfSize(size: number): Buffer {
  const buffer = Buffer.alloc(size);
  PNG_HEADER.copy(buffer, 0);
  return buffer;
}
