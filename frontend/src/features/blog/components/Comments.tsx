"use client";

import Link from "next/link";
import { useId, useState } from "react";

import { refreshBlogPages } from "../api/actions";
import { blogApi } from "../api/client";
import { errorMessage } from "../api/errors";
import { formatDate, loginHref, plural } from "../format";
import type { Comment, Page, PostDetail } from "../types";
import { LIMITS } from "../types";
import { ui } from "../ui";
import { isRegisteredUser, type Viewer } from "../viewer";
import { AuthorLink } from "./AuthorLink";
import { ConfirmDialog } from "./ConfirmDialog";
import { ModerateLink } from "./ModerateLink";
import { ReportButton } from "./ReportButton";

function commentError(body: string): string | null {
  const text = body.trim();
  if (!text) return "Write something before posting.";
  if (text.length > LIMITS.comment)
    return `A comment can be at most ${LIMITS.comment} characters.`;
  return null;
}

/** BLG-05 / BLG-07: a post's comments, 10 per page, with add, edit, delete and report. */
export function Comments({
  postId,
  initial,
  viewer,
  isPublished,
}: {
  postId: string;
  initial: Page<Comment>;
  viewer: Viewer | null;
  isPublished: boolean;
}) {
  const [page, setPage] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  async function loadPage(target: number) {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch(
        `/api/posts/${postId}?commentsPage=${target}`,
        { credentials: "same-origin" },
      );
      if (!response.ok) throw new Error("load failed");
      const detail = (await response.json()) as PostDetail;
      setPage(detail.comments);
    } catch {
      setLoadError("Could not load comments. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const canComment = isPublished && isRegisteredUser(viewer);

  return (
    <section aria-labelledby="comments-title" className="flex flex-col gap-4">
      <h2 id="comments-title" className={ui.h2}>
        {plural(page.total, "comment")}
      </h2>

      {canComment ? (
        <NewComment
          postId={postId}
          onAdded={async () => {
            // Newest comments are on the last page; show it.
            const last = Math.max(1, Math.ceil((page.total + 1) / page.pageSize));
            await loadPage(last);
          }}
        />
      ) : !viewer && isPublished ? (
        <p className={ui.muted}>
          <Link href={loginHref(`/blog/${postId}`)} className={ui.link}>
            Log in
          </Link>{" "}
          to join the conversation.
        </p>
      ) : null}

      {loadError && (
        <p role="alert" className={ui.alertError}>
          {loadError}{" "}
          <button
            type="button"
            className={ui.buttonLink}
            onClick={() => loadPage(page.page)}
          >
            Retry
          </button>
        </p>
      )}

      {page.items.length === 0 ? (
        <p className={ui.muted}>
          No comments yet.
          {canComment ? " Be the first to share your thoughts." : ""}
        </p>
      ) : (
        <ul className={`flex flex-col gap-3 ${loading ? "opacity-60" : ""}`}>
          {page.items.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              viewer={viewer}
              canInteract={isPublished}
              onChanged={() => loadPage(page.page)}
            />
          ))}
        </ul>
      )}

      {page.totalPages > 1 && (
        <nav aria-label="Comment pages" className="flex items-center justify-between">
          <button
            type="button"
            className={ui.buttonSecondary}
            disabled={loading || page.page <= 1}
            onClick={() => loadPage(page.page - 1)}
          >
            ← Older
          </button>
          <span className={ui.muted}>
            Page {page.page} of {page.totalPages}
          </span>
          <button
            type="button"
            className={ui.buttonSecondary}
            disabled={loading || page.page >= page.totalPages}
            onClick={() => loadPage(page.page + 1)}
          >
            Newer →
          </button>
        </nav>
      )}
    </section>
  );
}

function NewComment({
  postId,
  onAdded,
}: {
  postId: string;
  onAdded: () => Promise<void>;
}) {
  const id = useId();
  const [body, setBody] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldError = commentError(body);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (fieldError) return;
    setBusy(true);
    setError(null);
    try {
      await blogApi.addComment(postId, body.trim());
      setBody("");
      setTouched(false);
      void refreshBlogPages({ postId });
      await onAdded();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-2">
      <label htmlFor={id} className={ui.label}>
        Add a comment
      </label>
      <textarea
        id={id}
        rows={3}
        className={ui.textarea}
        value={body}
        maxLength={LIMITS.comment}
        onChange={(event) => setBody(event.target.value)}
        onBlur={() => body && setTouched(true)}
        aria-invalid={touched && !!fieldError}
        aria-describedby={`${id}-hint`}
      />
      <div className="flex items-center justify-between gap-2">
        <p
          id={`${id}-hint`}
          className={touched && fieldError ? ui.fieldError : ui.muted}
        >
          {touched && fieldError
            ? fieldError
            : `${body.trim().length}/${LIMITS.comment}`}
        </p>
        <button type="submit" className={ui.button} disabled={busy}>
          {busy ? "Posting…" : "Post comment"}
        </button>
      </div>
      {error && (
        <p role="alert" className={ui.alertError}>
          {error}
        </p>
      )}
    </form>
  );
}

function CommentItem({
  comment,
  viewer,
  canInteract,
  onChanged,
}: {
  comment: Comment;
  viewer: Viewer | null;
  canInteract: boolean;
  onChanged: () => Promise<void>;
}) {
  const id = useId();
  const isMine = !!viewer && comment.author.id === viewer.id;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const fieldError = commentError(draft);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (fieldError) return;
    setBusy(true);
    setError(null);
    try {
      await blogApi.editComment(comment.id, draft.trim());
      setEditing(false);
      void refreshBlogPages({ postId: comment.postId });
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await blogApi.deleteComment(comment.id);
      setConfirmOpen(false);
      void refreshBlogPages({ postId: comment.postId });
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={ui.card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          <span className="font-medium">
            <AuthorLink author={comment.author} />
          </span>{" "}
          <span className={ui.muted}>
            · {formatDate(comment.createdAt)}
            {comment.edited ? " · edited" : ""}
          </span>
        </p>
        {comment.isHidden && (
          <span className={`${ui.badge} ${ui.badgeHidden}`}>
            Hidden by a moderator
          </span>
        )}
      </div>

      {editing ? (
        <form onSubmit={save} noValidate className="mt-2 flex flex-col gap-2">
          <label htmlFor={id} className="sr-only">
            Edit comment
          </label>
          <textarea
            id={id}
            rows={3}
            className={ui.textarea}
            value={draft}
            maxLength={LIMITS.comment}
            onChange={(event) => setDraft(event.target.value)}
            aria-invalid={!!fieldError}
            aria-describedby={`${id}-hint`}
          />
          <p id={`${id}-hint`} className={fieldError ? ui.fieldError : ui.muted}>
            {fieldError ?? `${draft.trim().length}/${LIMITS.comment}`}
          </p>
          <div className="flex gap-2">
            <button type="submit" className={ui.button} disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              className={ui.buttonSecondary}
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setDraft(comment.body);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-ink">
          {comment.body}
        </p>
      )}

      {error && !confirmOpen && (
        <p role="alert" className={`${ui.alertError} mt-2`}>
          {error}
        </p>
      )}

      {!editing && (
        <div className="mt-2 flex gap-4">
          {isMine && canInteract && !comment.isHidden && (
            <button
              type="button"
              className={ui.buttonLink}
              onClick={() => setEditing(true)}
            >
              Edit
            </button>
          )}
          {isMine && (
            <button
              type="button"
              className={ui.buttonLink}
              onClick={() => setConfirmOpen(true)}
            >
              Delete
            </button>
          )}
          {!isMine && isRegisteredUser(viewer) && canInteract && (
            <ReportButton contentType="comment" contentId={comment.id} />
          )}
          {viewer?.role === "admin" && <ModerateLink contentType="comment" contentId={comment.id} />}
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Delete this comment?"
        message="Your comment will be removed permanently. This cannot be undone."
        confirmLabel="Delete comment"
        busy={busy}
        error={confirmOpen ? error : null}
        onConfirm={remove}
        onCancel={() => {
          setConfirmOpen(false);
          setError(null);
        }}
      />
    </li>
  );
}
