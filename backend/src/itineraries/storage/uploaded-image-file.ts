/**
 * The parts of a Multer upload this module uses. Declared here instead of
 * relying on `Express.Multer.File`, whose type package is not installed in
 * the project (adding it would mean changing the shared package.json).
 */
export interface UploadedImageFile {
  buffer: Buffer;
  size: number;
  mimetype: string;
  originalname: string;
}
