import type { Metadata } from "next";
import { Suspense } from "react";

import { getViewer } from "@/features/blog/api/server";
import { LoginRequired, NotAllowed } from "@/features/blog/components/LoginRequired";
import { PostEditor } from "@/features/blog/components/PostEditor";
import { ui } from "@/features/blog/ui";
import { isRegisteredUser } from "@/features/blog/viewer";

export const metadata: Metadata = { title: "Write a post" };

/** BLG-01: write a new post (dynamic SSR + client form, section 9). */
export default function NewPostPage() {
  return (
    <main className={ui.pageNarrow}>
      <h1 className={`${ui.h1} mb-6`}>Write a post</h1>
      <Suspense fallback={<div className={`${ui.skeleton} h-96 w-full`} aria-busy="true" />}>
        <NewPostForm />
      </Suspense>
    </main>
  );
}

async function NewPostForm() {
  const viewer = await getViewer();
  if (!viewer) {
    return <LoginRequired returnTo="/blog/new" message="Log in to write a post." />;
  }
  if (!isRegisteredUser(viewer)) {
    return <NotAllowed message="Only registered travellers can write blog posts." />;
  }
  return <PostEditor />;
}
