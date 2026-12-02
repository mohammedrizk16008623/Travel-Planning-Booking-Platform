/**
 * Blog data loaded on the server (Server Components).
 *
 * - Public data (a published post, an author page) is loaded as a guest and
 *   cached with `use cache`, so those pages are served statically and
 *   refreshed in the background (ISR, project description section 9).
 * - Personal data (my posts, a post I am editing) forwards the visitor's
 *   login cookie and is never cached.
 */
import { cacheLife, cacheTag } from "next/cache";
import { cookies } from "next/headers";

import type {
  AuthorPage,
  MyPostSummary,
  Page,
  PostDetail,
  PostSort,
  PostSummary,
  PostStatus,
} from "../types";
import { ApiError, toApiError } from "./errors";
import { blogTags } from "./tags";

/** Where the NestJS backend runs (server side only). */
const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:3000";

async function getJson<T>(path: string, cookieHeader?: string): Promise<T> {
  const response = await fetch(`${BACKEND_URL}/api${path}`, {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
  if (!response.ok) {
    throw await toApiError(response);
  }
  return (await response.json()) as T;
}

async function loginCookie(): Promise<string> {
  return (await cookies()).toString();
}

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

/** null when the post is not public (draft, hidden, deleted or missing). */
export async function getPublicPost(
  id: string,
  commentsPage = 1,
): Promise<PostDetail | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(blogTags.post(id), blogTags.all);
  try {
    return await getJson<PostDetail>(`/posts/${id}${query({ commentsPage })}`);
  } catch (error) {
    if (error instanceof ApiError && (error.isNotFound || error.status === 400)) {
      return null;
    }
    throw error;
  }
}

/** null when the author does not exist or is not a public blog author. */
export async function getAuthorPage(
  id: string,
  postsPage = 1,
  itinerariesPage = 1,
): Promise<AuthorPage | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(blogTags.author(id), blogTags.all);
  try {
    return await getJson<AuthorPage>(
      `/authors/${id}${query({ postsPage, itinerariesPage })}`,
    );
  } catch (error) {
    if (error instanceof ApiError && (error.isNotFound || error.status === 400)) {
      return null;
    }
    throw error;
  }
}

/** BLG-02 / BLG-09: published posts, searched and sorted. Always fresh. */
export function listPosts(params: {
  q?: string;
  tag?: string;
  sort?: PostSort;
  page?: number;
}): Promise<Page<PostSummary>> {
  return getJson<Page<PostSummary>>(`/posts${query(params)}`);
}

/** BLG-08: published posts with a tag. Always fresh. */
export function listTagPosts(tag: string, page = 1): Promise<Page<PostSummary>> {
  return getJson<Page<PostSummary>>(
    `/tags/${encodeURIComponent(tag)}/posts${query({ page })}`,
  );
}

/** BLG-03: the logged-in user's posts, drafts included. */
export async function listMyPosts(
  page = 1,
  status?: PostStatus,
): Promise<Page<MyPostSummary>> {
  return getJson<Page<MyPostSummary>>(
    `/posts/mine${query({ page, status })}`,
    await loginCookie(),
  );
}

/** A post as the logged-in user sees it (drafts included for the author). */
export async function getPostAsViewer(id: string): Promise<PostDetail> {
  return getJson<PostDetail>(`/posts/${id}`, await loginCookie());
}

/** The logged-in user, or null for a guest or an expired session. */
export async function getViewer(): Promise<{
  id: string;
  name: string;
  role: string;
} | null> {
  const cookieHeader = await loginCookie();
  if (!cookieHeader.includes("access_token=")) return null;
  try {
    return await getJson(`/auth/me`, cookieHeader);
  } catch {
    return null;
  }
}
