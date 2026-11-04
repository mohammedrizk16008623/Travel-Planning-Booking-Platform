/**
 * GEN-08: only JPG and PNG are accepted.
 *
 * The file name and the Content-Type header are chosen by the client and can
 * lie (a GIF renamed to "photo.png"). Image formats start with fixed "magic
 * bytes", so the real type is decided from the file's first bytes instead.
 */
export type AllowedImageType = 'image/jpeg' | 'image/png';

const SIGNATURES: { mimeType: AllowedImageType; bytes: number[] }[] = [
  { mimeType: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
  {
    mimeType: 'image/png',
    bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  },
];

export const IMAGE_EXTENSIONS: Record<AllowedImageType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

/** Returns the real image type, or null if it is not a JPG or PNG. */
export function detectImageType(buffer: Buffer): AllowedImageType | null {
  for (const { mimeType, bytes } of SIGNATURES) {
    if (
      buffer.length >= bytes.length &&
      bytes.every((byte, index) => buffer[index] === byte)
    ) {
      return mimeType;
    }
  }
  return null;
}
