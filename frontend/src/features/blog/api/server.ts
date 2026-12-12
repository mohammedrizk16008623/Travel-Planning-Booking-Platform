/**
 * Blog data loaded on the server (Server Components).
 *
 * - Posts and author pages read current trip visibility on each request.
 *   An owner can change visibility independently of the blog.
 * - Personal data (my posts, a post I am editing) forwards the visitor's
 *   login cookie and is never cached.
 */
import { cache } from "react";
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

/** Where the NestJS backend runs (server side only). */
const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:3000";

async function getJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BACKEND_URL}/api${path}`, init);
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
// Deduplicate metadata and page reads within one request only. A private
// trip must disappear even if the editor never sends the refresh action.
export const getPublicPost = cache(async function getPublicPost(
  id: string,
  commentsPage = 1,
): Promise<PostDetail | null> {
  try {
    return await getJson<PostDetail>(`/posts/${id}${query({ commentsPage })}`, { cache: "no-store" });
  } catch (error) {
    if (error instanceof ApiError && (error.isNotFound || error.status === 400)) {
      return null;
    }
    throw error;
  }
});

/** null when the author does not exist or is not a public blog author. */
export async function getAuthorPage(
  id: string,
  postsPage = 1,
  itinerariesPage = 1,
): Promise<AuthorPage | null> {
  try {
    return await getJson<AuthorPage>(
      `/authors/${id}${query({ postsPage, itinerariesPage })}`,
      { cache: "no-store" },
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
    { headers: { cookie: await loginCookie() } },
  );
}

/** A post as the logged-in user sees it (drafts included for the author). */
export async function getPostAsViewer(id: string): Promise<PostDetail> {
  return getJson<PostDetail>(`/posts/${id}`, { headers: { cookie: await loginCookie() } });
}
