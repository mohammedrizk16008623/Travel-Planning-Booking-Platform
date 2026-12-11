/** Inline validation for the post form (GEN-02), mirroring the backend rules. */
import { IMAGE_TYPES, LIMITS } from "./types";

export interface PostFields {
  title: string;
  body: string;
  tags: string;
}

export type PostFieldErrors = Partial<Record<keyof PostFields, string>>;

/** "Cairo, food , cairo" -> ["cairo", "food"] (the backend stores tags lower-case). */
export function parseTags(text: string): string[] {
  const tags = text
    .split(",")
    .map((tag) => tag.trim().replace(/^#/, "").toLowerCase())
    .filter(Boolean);
  return [...new Set(tags)];
}

export function validatePost(fields: PostFields): PostFieldErrors {
  const errors: PostFieldErrors = {};
  const title = fields.title.trim();
  const body = fields.body.trim();
  const tags = parseTags(fields.tags);

  if (!title) errors.title = "Give your post a title.";
  else if (title.length > LIMITS.title)
    errors.title = `The title can be at most ${LIMITS.title} characters.`;

  if (!body) errors.body = "Write the text of your post.";
  else if (body.length > LIMITS.body)
    errors.body = `The text can be at most ${LIMITS.body.toLocaleString("en")} characters.`;

  if (tags.length > LIMITS.tags)
    errors.tags = `Use at most ${LIMITS.tags} tags.`;
  else if (tags.some((tag) => tag.length > LIMITS.tagLength))
    errors.tags = `Each tag can be at most ${LIMITS.tagLength} characters.`;

  return errors;
}

/** null when the file can be uploaded (GEN-08: JPG or PNG, up to 5 MB). */
export function imageFileError(file: File): string | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return `“${file.name}” is not a JPG or PNG image.`;
  }
  if (file.size > LIMITS.imageBytes) {
    return `“${file.name}” is larger than 5 MB.`;
  }
  return null;
}
