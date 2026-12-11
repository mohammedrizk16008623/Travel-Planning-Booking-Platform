import type { Metadata } from "next";
import { Suspense } from "react";

import { ApiError, errorMessage, settle } from "@/features/blog/api/errors";
import { getPostAsViewer } from "@/features/blog/api/server";
import {
  LoadError,
  LoginRequired,
  NotAllowed,
} from "@/features/blog/components/LoginRequired";
import { PostEditor } from "@/features/blog/components/PostEditor";
import { isObjectId } from "@/features/blog/format";
import { ui } from "@/features/blog/ui";
import { requireUser } from "@/features/platform/server";
import { PageLoading } from "@/components/site/PageLoading";

export const metadata: Metadata = { title: "Edit post" };

/** BLG-04 / BLG-08 / BLG-10: edit one of my posts (dynamic SSR + client form). */
export default function EditPostPage({
  params,
  searchParams,
}: PageProps<"/blog/[id]/edit">) {
  return (
    <main className={ui.pageNarrow}>
      <h1 className={`${ui.h1} mb-6`}>Edit post</h1>
      <Suspense fallback={<PageLoading label="Loading the post" />}>
        <EditForm params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function EditForm({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  // Problems from creating the post (e.g. an image that failed to upload).
  const issues = (await searchParams).issues;
  const notice =
    typeof issues === "string" ? issues.split("\n").filter(Boolean).slice(0, 10) : [];
  const returnTo = `/blog/${id}/edit`;

  // Renews an expired session, or sends a guest to log in and back (ACC-10).
  await requireUser(returnTo);
  if (!isObjectId(id)) {
    return <NotAllowed message="This post could not be found." />;
  }

  const loaded = await settle(getPostAsViewer(id));
  if (loaded.ok) {
    if (!loaded.data.isMine) {
      return <NotAllowed message="You can only edit your own posts." />;
    }
    return <PostEditor post={loaded.data} notice={notice} />;
  }
  const error = loaded.error;
  if (error instanceof ApiError && (error.isNotFound || error.status === 400)) {
    return <NotAllowed message="This post could not be found." />;
  }
  if (error instanceof ApiError && error.isUnauthorized) {
    return <LoginRequired returnTo={returnTo} message="Your session expired. Log in again." />;
  }
  return (
    <LoadError
      message={`The post could not be loaded. ${errorMessage(error)}`}
      retryHref={returnTo}
    />
  );
}
