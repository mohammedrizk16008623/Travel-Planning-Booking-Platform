import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ApiError, errorMessage } from "@/features/blog/api/errors";
import { getViewer, listMyPosts } from "@/features/blog/api/server";
import { DeletePostButton } from "@/features/blog/components/DeletePostButton";
import { EmptyState } from "@/features/blog/components/EmptyState";
import {
  LoadError,
  LoginRequired,
  NotAllowed,
} from "@/features/blog/components/LoginRequired";
import { Pagination } from "@/features/blog/components/Pagination";
import { formatDate, plural } from "@/features/blog/format";
import type { PostStatus } from "@/features/blog/types";
import { ui } from "@/features/blog/ui";
import { isRegisteredUser } from "@/features/blog/viewer";

export const metadata: Metadata = { title: "My posts" };

type SearchParams = Record<string, string | string[] | undefined>;

/** BLG-03: my posts, drafts included (dynamic SSR, section 9). */
export default function MyPostsPage({ searchParams }: PageProps<"/blog/mine">) {
  return (
    <main className={ui.page}>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className={ui.h1}>My posts</h1>
        <Link href="/blog/new" className={ui.button}>
          Write a post
        </Link>
      </div>
      <Suspense fallback={<div className={`${ui.skeleton} h-64 w-full`} aria-busy="true" />}>
        <MyPosts searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const FILTERS: { label: string; status?: PostStatus }[] = [
  { label: "All" },
  { label: "Drafts", status: "draft" },
  { label: "Published", status: "published" },
];

async function MyPosts({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const status =
    params.status === "draft" || params.status === "published"
      ? (params.status as PostStatus)
      : undefined;
  const page = Math.max(1, Number.parseInt(String(params.page ?? "1"), 10) || 1);
  const deleted = params.deleted === "1";

  const viewer = await getViewer();
  if (!viewer) {
    return <LoginRequired returnTo="/blog/mine" message="Log in to see your posts." />;
  }
  if (!isRegisteredUser(viewer)) {
    return <NotAllowed message="Only registered travellers have blog posts." />;
  }

  let result;
  try {
    result = await listMyPosts(page, status);
  } catch (error) {
    if (error instanceof ApiError && error.isUnauthorized) {
      return <LoginRequired returnTo="/blog/mine" message="Your session expired. Log in again." />;
    }
    return (
      <LoadError
        message={`Your posts could not be loaded. ${errorMessage(error)}`}
        retryHref="/blog/mine"
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {deleted && (
        <p role="status" className={ui.alertSuccess}>
          Your post was deleted.
        </p>
      )}

      <nav aria-label="Filter posts" className="flex gap-2">
        {FILTERS.map((filter) => {
          const active = filter.status === status;
          return (
            <Link
              key={filter.label}
              href={filter.status ? `/blog/mine?status=${filter.status}` : "/blog/mine"}
              aria-current={active ? "page" : undefined}
              className={active ? ui.button : ui.buttonSecondary}
            >
              {filter.label}
            </Link>
          );
        })}
      </nav>

      {result.items.length === 0 ? (
        <EmptyState
          title={
            status === "draft"
              ? "You have no drafts."
              : status === "published"
                ? "You have not published any posts yet."
                : "You have not written any posts yet."
          }
          action={{ href: "/blog/new", label: "Write a post" }}
        >
          Drafts are only visible to you until you publish them.
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {result.items.map((post) => (
            <li key={post.id} className={`${ui.card} flex flex-col gap-2`}>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`${ui.badge} ${
                    post.status === "published"
                      ? "bg-green-100 text-green-900"
                      : "bg-zinc-200 text-zinc-800"
                  }`}
                >
                  {post.status === "published" ? "Published" : "Draft"}
                </span>
                {post.isHidden && (
                  <span className={`${ui.badge} bg-amber-100 text-amber-900`}>
                    Hidden by a moderator
                  </span>
                )}
              </div>
              <h2 className={ui.h2}>
                <Link href={`/blog/${post.id}`} className="hover:underline">
                  {post.title}
                </Link>
              </h2>
              <p className={ui.muted}>
                {post.status === "published" ? "Published" : "Last saved"}{" "}
                {formatDate(post.status === "published" ? post.date : post.updatedAt)} ·{" "}
                {plural(post.likeCount, "like")} · {plural(post.commentCount, "comment")}
              </p>
              <div className="flex gap-4">
                <Link href={`/blog/${post.id}/edit`} className={ui.buttonLink}>
                  Edit<span className="sr-only"> “{post.title}”</span>
                </Link>
                <DeletePostButton postId={post.id} title={post.title} authorId={viewer.id} />
              </div>
            </li>
          ))}
        </ul>
      )}

      <Pagination
        basePath="/blog/mine"
        params={{ status }}
        page={result.page}
        totalPages={result.totalPages}
      />
    </div>
  );
}
