/**
 * Blog API calls made from the browser (client components).
 *
 * Requests go to /api/... on the frontend's own origin; next.config.ts
 * forwards them to the backend, so the httpOnly login cookie is sent and
 * no CORS setup is needed.
 */
import type {
  Comment,
  LikeResult,
  PostDetail,
  PostImagesResult,
  PostInput,
  ReportContentType,
} from "../types";
import { refreshSession } from "@/features/platform/client";
import { loginUrl } from "@/features/platform/navigation";

import { toApiError } from "./errors";

/**
 * Like the shared api() (features/platform/client.ts): an expired login
 * session is renewed once and the request retried; if that fails the user
 * is sent to log in and brought back. Kept separate because it also sends
 * image uploads (FormData) and lets guests ask "who is looking" quietly.
 */
async function request<T>(
  path: string,
  init: RequestInit = {},
  { loginOnUnauthorized = true } = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const send = () =>
    fetch(`/api${path}`, {
      ...init,
      headers,
      credentials: "same-origin",
      cache: "no-store",
    });

  let response = await send();
  if (response.status === 401) {
    if (await refreshSession().catch(() => false)) {
      response = await send();
    }
    if (response.status === 401 && loginOnUnauthorized) {
      const here = window.location.pathname + window.location.search + window.location.hash;
      window.location.assign(loginUrl(here));
    }
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

const json = (value: unknown) => JSON.stringify(value);

export const blogApi = {
  createPost: (input: PostInput) =>
    request<PostDetail>("/posts", { method: "POST", body: json(input) }),

  updatePost: (id: string, input: Partial<PostInput>) =>
    request<PostDetail>(`/posts/${id}`, { method: "PATCH", body: json(input) }),

  deletePost: (id: string) =>
    request<void>(`/posts/${id}`, { method: "DELETE" }),

  addComment: (postId: string, body: string) =>
    request<Comment>(`/posts/${postId}/comments`, {
      method: "POST",
      body: json({ body }),
    }),

  editComment: (id: string, body: string) =>
    request<Comment>(`/comments/${id}`, { method: "PATCH", body: json({ body }) }),

  deleteComment: (id: string) =>
    request<void>(`/comments/${id}`, { method: "DELETE" }),

  like: (postId: string) =>
    request<LikeResult>(`/posts/${postId}/like`, { method: "POST" }),

  unlike: (postId: string) =>
    request<LikeResult>(`/posts/${postId}/like`, { method: "DELETE" }),

  uploadImage: (postId: string, file: File) => {
    const form = new FormData();
    form.append("image", file);
    return request<PostImagesResult>(`/posts/${postId}/images`, {
      method: "POST",
      body: form,
    });
  },

  deleteImage: (postId: string, imageId: string) =>
    request<PostImagesResult>(`/posts/${postId}/images/${imageId}`, {
      method: "DELETE",
    }),

  attachItinerary: (postId: string, itineraryId: string | null) =>
    request<PostDetail>(`/posts/${postId}/itinerary`, {
      method: "PATCH",
      body: json({ itineraryId }),
    }),

  /** GEN-09: report a post or comment, at most once per item. */
  report: (contentType: ReportContentType, contentId: string, reason: string) =>
    request<unknown>("/reports", {
      method: "POST",
      body: json({ contentType, contentId, reason }),
    }),

  /** The logged-in user, or null for a guest. */
  me: async (): Promise<{ id: string; name: string; role: string } | null> => {
    try {
      // A guest stays a guest: never sent to the login page from here.
      return await request<{ id: string; name: string; role: string }>(
        "/auth/me",
        {},
        { loginOnUnauthorized: false },
      );
    } catch {
      return null;
    }
  },
};
