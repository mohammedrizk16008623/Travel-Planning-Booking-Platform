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

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      const result = liked
        ? await blogApi.unlike(postId)
        : await blogApi.like(postId);
      setLiked(result.liked);
      setCount(result.likeCount);
      void refreshBlogPages({ postId });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setLiked(true); // already liked (e.g. in another tab)
      } else if (err instanceof ApiError && err.isNotFound && liked) {
        setLiked(false); // already removed
      } else {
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
