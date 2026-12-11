"use client";

import Link from "next/link";
import { useState } from "react";

import { refreshBlogPages } from "../api/actions";
import { blogApi } from "../api/client";
import { ApiError, errorMessage } from "../api/errors";
import { loginHref, plural } from "../format";
import { ui } from "../ui";

/** BLG-06: like or unlike a published post, once per user. */
export function LikeButton({
  postId,
  initialCount,
  initialLiked,
  canLike,
  isGuest,
}: {
  postId: string;
  initialCount: number;
  initialLiked: boolean;
  /** Only registered users can like (admins and moderators cannot). */
  canLike: boolean;
  isGuest: boolean;
}) {
  const [liked, setLiked] = useState(initialLiked);
  const [count, setCount] = useState(initialCount);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Shows the new state at once; the backend's answer then sets the real
  // count, or the old state comes back with the error
  async function toggle() {
    const was = liked;
    setBusy(true);
    setError(null);
    setLiked(!was);
    setCount((c) => Math.max(0, c + (was ? -1 : 1)));
    try {
      const result = was
        ? await blogApi.unlike(postId)
        : await blogApi.like(postId);
      setLiked(result.liked);
      setCount(result.likeCount);
      void refreshBlogPages({ postId });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // BLG-06: already liked in another tab. That like is in the count,
        // so the count shown (one more than this page knew) is right
        setLiked(true);
        void refreshBlogPages({ postId });
      } else if (err instanceof ApiError && err.isNotFound && was) {
        setLiked(false); // already removed in another tab: one fewer, as shown
        void refreshBlogPages({ postId });
      } else {
        setLiked(was);
        setCount((c) => Math.max(0, c + (was ? 1 : -1)));
        setError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  const countText = plural(count, "like");

  if (isGuest) {
    return (
      <p className={ui.muted}>
        {countText} ·{" "}
        <Link href={loginHref(`/blog/${postId}`)} className={ui.link}>
          Log in to like
        </Link>
      </p>
    );
  }

  if (!canLike) {
    return <p className={ui.muted}>{countText}</p>;
  }

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={liked}
        className={liked ? ui.button : ui.buttonSecondary}
      >
        <span aria-hidden>{liked ? "♥" : "♡"}</span>
        {liked ? "Liked" : "Like"}
      </button>
      <span className={ui.muted}>{countText}</span>
      {error && (
        <span role="alert" className={ui.fieldError}>
          {error}
        </span>
      )}
    </div>
  );
}
