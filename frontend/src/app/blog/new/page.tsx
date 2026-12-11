import type { Metadata } from "next";
import { Suspense } from "react";

import { NotAllowed } from "@/features/blog/components/LoginRequired";
import { PostEditor } from "@/features/blog/components/PostEditor";
import { ui } from "@/features/blog/ui";
import { isRegisteredUser } from "@/features/blog/viewer";
import { requireUser } from "@/features/platform/server";
import { PageLoading } from "@/components/site/PageLoading";

export const metadata: Metadata = { title: "Write a post" };

/** BLG-01: write a new post (dynamic SSR + client form, section 9). */
export default function NewPostPage() {
  return (
    <main className={ui.pageNarrow}>
      <h1 className={`${ui.h1} mb-6`}>Write a post</h1>
      <Suspense fallback={<PageLoading label="Loading the editor" />}>
        <NewPostForm />
      </Suspense>
    </main>
  );
}

async function NewPostForm() {
  // Renews an expired session, or sends a guest to log in and back (ACC-10).
  const viewer = await requireUser("/blog/new");
  if (!isRegisteredUser(viewer)) {
    return <NotAllowed message="Only registered travellers can write blog posts." />;
  }
  return <PostEditor />;
}
