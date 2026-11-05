import { Types } from 'mongoose';

import { UserRole, UserStatus } from '../users/schemas/user.schema';
import { BlogUser } from './auth/blog-auth.guard';
import { PostStatus } from './schemas/post.schema';

/** URL prefix under which stored post images are served (GEN-08). */
export const POST_IMAGE_ROUTE = 'api/post-images';

/** ACC-12: what a deactivated (or removed) account is shown as. */
export const DELETED_USER = 'Deleted user';

/** Length of the excerpt shown in search results (BLG-09). */
export const EXCERPT_LENGTH = 200;

export interface AuthorSource {
  _id: Types.ObjectId;
  name: string;
  status: UserStatus;
}

export interface AuthorView {
  id: string | null;
  name: string;
}

export interface ImageSource {
  _id: Types.ObjectId;
  fileName: string;
  mimeType: string;
  size: number;
}

export interface ImageView {
  id: string;
  url: string;
  mimeType: string;
  size: number;
}

/** The post fields the views and access checks need (documents or lean). */
export interface PostSource {
  _id: Types.ObjectId;
  authorId: Types.ObjectId;
  title: string;
  body: string;
  tags: string[];
  status: PostStatus;
  publishedAt: Date | null;
  images: ImageSource[];
  likeCount: number;
  commentCount: number;
  isHidden: boolean;
  itineraryId?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CommentSource {
  _id: Types.ObjectId;
  postId: Types.ObjectId;
  authorId: Types.ObjectId;
  body: string;
  isHidden: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * ACC-12: a deactivated user's comments are shown as "Deleted user" and
 * link to no profile. A missing account is treated the same way.
 */
export function toAuthorView(
  author: AuthorSource | null | undefined,
): AuthorView {
  if (!author || author.status === UserStatus.DEACTIVATED) {
    return { id: null, name: DELETED_USER };
  }
  return { id: author._id.toString(), name: author.name };
}

export function toImageView(image: ImageSource): ImageView {
  // Only the file name is stored; the URL is built here, so changing how
  // images are served never requires changing stored data.
  return {
    id: image._id.toString(),
    url: `/${POST_IMAGE_ROUTE}/${image.fileName}`,
    mimeType: image.mimeType,
    size: image.size,
  };
}

/** BLG-09: plain-text excerpt, whitespace collapsed, cut on a word. */
export function makeExcerpt(body: string): string {
  const text = body.replace(/\s+/g, ' ').trim();
  if (text.length <= EXCERPT_LENGTH) {
    return text;
  }
  const cut = text.slice(0, EXCERPT_LENGTH);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > EXCERPT_LENGTH / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** The date shown for a post: when it was published (drafts: created). */
export function postDate(post: Pick<PostSource, 'publishedAt' | 'createdAt'>) {
  return post.publishedAt ?? post.createdAt;
}

/**
 * The ONLY condition under which anyone may see a post (BLG-02, GEN-10,
 * ACC-12): published, not hidden by an admin, and its author's account is
 * not deactivated. Suspended authors' posts stay visible (ACC-16).
 */
export function isPubliclyVisible(
  post: Pick<PostSource, 'status' | 'isHidden'>,
  authorStatus: UserStatus | null,
): boolean {
  return (
    post.status === PostStatus.PUBLISHED &&
    !post.isHidden &&
    authorStatus !== null &&
    authorStatus !== UserStatus.DEACTIVATED
  );
}

/** Drafts and hidden posts: only the author and admins (GEN-10). */
export function canViewPost(
  post: Pick<PostSource, 'status' | 'isHidden' | 'authorId'>,
  authorStatus: UserStatus | null,
  viewer: BlogUser | null,
): boolean {
  if (isPubliclyVisible(post, authorStatus)) {
    return true;
  }
  return (
    viewer !== null &&
    (viewer.userId === post.authorId.toString() ||
      viewer.role === UserRole.ADMIN)
  );
}

/** BLG-02 / BLG-09: one row of a public list or search. */
export function toPostSummary(
  post: PostSource,
  author: AuthorSource | null | undefined,
) {
  return {
    id: post._id.toString(),
    title: post.title,
    author: toAuthorView(author),
    date: postDate(post),
    excerpt: makeExcerpt(post.body),
    tags: post.tags,
    coverImageUrl: post.images[0] ? toImageView(post.images[0]).url : null,
    likeCount: post.likeCount,
    commentCount: post.commentCount,
  };
}

export type PostSummaryView = ReturnType<typeof toPostSummary>;

/** BLG-03: one row of "my posts" (drafts included). */
export function toMyPostSummary(post: PostSource) {
  return {
    id: post._id.toString(),
    title: post.title,
    status: post.status,
    date: postDate(post),
    tags: post.tags,
    likeCount: post.likeCount,
    commentCount: post.commentCount,
    isHidden: post.isHidden,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
  };
}

export function toCommentView(
  comment: CommentSource,
  author: AuthorSource | null | undefined,
) {
  return {
    id: comment._id.toString(),
    postId: comment.postId.toString(),
    author: toAuthorView(author),
    body: comment.body,
    isHidden: comment.isHidden,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
    edited: comment.updatedAt.getTime() - comment.createdAt.getTime() > 1000,
  };
}

export type CommentView = ReturnType<typeof toCommentView>;
