/**
 * Blog data as the backend returns it (backend/src/blog/post-view.ts).
 * Dates arrive as ISO strings.
 */

export type PostStatus = "draft" | "published";
export type PostSort = "newest" | "oldest" | "popular";

/** Limits enforced by the backend; mirrored here for inline validation (GEN-02). */
export const LIMITS = {
  title: 150,
  body: 20000,
  tags: 5,
  tagLength: 30,
  comment: 500,
  images: 5,
  imageBytes: 5 * 1024 * 1024,
  reportReason: 1000,
} as const;

export const IMAGE_TYPES = ["image/jpeg", "image/png"] as const;

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** A deactivated author shows as "Deleted user" with no id (ACC-12). */
export interface AuthorRef {
  id: string | null;
  name: string;
}

export interface PostImage {
  id: string;
  /** Relative to the backend, e.g. /api/post-images/abc.png */
  url: string;
  mimeType: string;
  size: number;
}

export interface PostSummary {
  id: string;
  title: string;
  author: AuthorRef;
  date: string;
  excerpt: string;
  tags: string[];
  coverImageUrl: string | null;
  likeCount: number;
  commentCount: number;
}

export interface MyPostSummary {
  id: string;
  title: string;
  status: PostStatus;
  date: string;
  tags: string[];
  likeCount: number;
  commentCount: number;
  isHidden: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Comment {
  id: string;
  postId: string;
  author: AuthorRef;
  body: string;
  isHidden: boolean;
  createdAt: string;
  updatedAt: string;
  edited: boolean;
}

export interface ItinerarySummary {
  id: string;
  title: string;
  countries: string[];
  startDate: string;
  endDate: string;
  dayCount: number;
  visibility: string;
}

export interface PostDetail {
  id: string;
  title: string;
  body: string;
  author: AuthorRef;
  date: string;
  status: PostStatus;
  tags: string[];
  images: PostImage[];
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  isMine: boolean;
  isHidden: boolean;
  itinerary: ItinerarySummary | null;
  comments: Page<Comment>;
  createdAt: string;
  updatedAt: string;
}

export interface AuthorPage {
  id: string;
  name: string;
  joinedAt: string;
  posts: Page<PostSummary>;
  publicItineraries: Page<ItinerarySummary>;
}

export interface LikeResult {
  postId: string;
  liked: boolean;
  likeCount: number;
}

export interface PostImagesResult {
  postId: string;
  images: PostImage[];
}

export interface PostInput {
  title: string;
  body: string;
  tags: string[];
  status: PostStatus;
}

/** GEN-09: what can be reported (POST /api/reports); reviews and itineraries reuse the blog's dialog */
export type ReportContentType = "post" | "comment" | "review" | "itinerary";
