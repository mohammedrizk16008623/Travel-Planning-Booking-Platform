"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { refreshBlogPages } from "../api/actions";
import { blogApi } from "../api/client";
import { errorMessage } from "../api/errors";
import type { PostDetail } from "../types";
import { ui } from "../ui";
import { isRegisteredUser, type Viewer } from "../viewer";
import { Comments } from "./Comments";
import { ConfirmDialog } from "./ConfirmDialog";
import { LikeButton } from "./LikeButton";
import { ModerateLink } from "./ModerateLink";
import { ReportButton } from "./ReportButton";

type State =
  | { status: "loading" }
  | { status: "ready"; viewer: Viewer | null; post: PostDetail };

/**
 * The parts of a post page that depend on who is looking: like state,
 * the author's edit/delete actions, reporting and comments. The article
 * itself comes from the cached page; this loads the viewer's view of it.
 */
export function PostInteractions({ post }: { post: PostDetail }) {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const viewer = await blogApi.me();
      let fresh = post;
      if (viewer) {
        try {
          const response = await fetch(`/api/posts/${post.id}`, {
            credentials: "same-origin",
          });
          if (response.ok) fresh = (await response.json()) as PostDetail;
        } catch {
          // Keep the cached version; actions still work.
        }
      }
      if (!cancelled) setState({ status: "ready", viewer, post: fresh });
    })();
    return () => {
      cancelled = true;
    };
  }, [post]);

  if (state.status === "loading") {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <div className={`${ui.skeleton} h-10 w-40`} />
        <div className={`${ui.skeleton} h-24 w-full`} />
        <span className="sr-only">Loading likes and comments…</span>
      </div>
    );
  }

  const { viewer, post: current } = state;
  const isPublished = current.status === "published" && !current.isHidden;

  return (
    <div className="flex flex-col gap-8">
      <div className={`flex flex-wrap items-center justify-between gap-4 border-y-[1.5px] py-4 ${ui.rule}`}>
        <LikeButton
          postId={current.id}
          initialCount={current.likeCount}
          initialLiked={current.likedByMe}
          canLike={isPublished && isRegisteredUser(viewer)}
          isGuest={!viewer}
        />
        <div className="flex items-center gap-4">
          {current.isMine && <OwnerActions post={current} />}
          {!current.isMine && isPublished && isRegisteredUser(viewer) && (
            <ReportButton contentType="post" contentId={current.id} />
          )}
          {viewer?.role === "admin" && <ModerateLink contentType="post" contentId={current.id} />}
        </div>
      </div>
      <Comments
        postId={current.id}
        initial={current.comments}
        viewer={viewer}
        isPublished={isPublished}
      />
    </div>
  );
}

/** BLG-04: the author edits or deletes their post. */
function OwnerActions({ post }: { post: PostDetail }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await blogApi.deletePost(post.id);
      await refreshBlogPages({ postId: post.id, authorId: post.author.id });
      router.push("/blog/mine?deleted=1");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <Link href={`/blog/${post.id}/edit`} className={ui.buttonSecondary}>
        Edit
      </Link>
      <button type="button" className={ui.buttonDanger} onClick={() => setOpen(true)}>
        Delete
      </button>
      <ConfirmDialog
        open={open}
        title="Delete this post?"
        message="The post, its comments, likes and images will be removed permanently. This cannot be undone."
        confirmLabel="Delete post"
        busy={busy}
        error={error}
        onConfirm={remove}
        onCancel={() => {
          setOpen(false);
          setError(null);
        }}
      />
    </>
  );
}
