"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { refreshBlogPages } from "../api/actions";
import { blogApi } from "../api/client";
import { errorMessage } from "../api/errors";
import { ui } from "../ui";
import { ConfirmDialog } from "./ConfirmDialog";

/** BLG-04: delete one of my posts, after confirming (GEN-03). */
export function DeletePostButton({
  postId,
  title,
  authorId,
}: {
  postId: string;
  title: string;
  authorId: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await blogApi.deletePost(postId);
      await refreshBlogPages({ postId, authorId });
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className={ui.buttonLink} onClick={() => setOpen(true)}>
        Delete<span className="sr-only"> “{title}”</span>
      </button>
      <ConfirmDialog
        open={open}
        title="Delete this post?"
        message={`“${title}” and its comments, likes and images will be removed permanently. This cannot be undone.`}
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
