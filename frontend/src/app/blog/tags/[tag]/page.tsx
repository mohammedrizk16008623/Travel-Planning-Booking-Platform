import type { Metadata } from "next";
import { Suspense } from "react";

import { ApiError, errorMessage, settle } from "@/features/blog/api/errors";
import { listTagPosts } from "@/features/blog/api/server";
import { EmptyState } from "@/features/blog/components/EmptyState";
import { LoadError } from "@/features/blog/components/LoginRequired";
import { Pagination } from "@/features/blog/components/Pagination";
import { PostCard } from "@/features/blog/components/PostCard";
import { ui } from "@/features/blog/ui";
import { PageLoading } from "@/components/site/PageLoading";

type SearchParams = Record<string, string | string[] | undefined>;

/** BLG-08: published posts with a tag (dynamic SSR, like the listing). */
export default function TagPage({ params, searchParams }: PageProps<"/blog/tags/[tag]">) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<PageLoading label="Loading posts" />}>
        <TagPosts params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function TagPosts({
  params,
  searchParams,
}: {
  params: Promise<{ tag: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const tag = safeDecode((await params).tag).trim().toLowerCase();
  const query = await searchParams;
  const page = Math.max(1, Number.parseInt(String(query.page ?? "1"), 10) || 1);
  const basePath = `/blog/tags/${encodeURIComponent(tag)}`;

  const loaded = await settle(listTagPosts(tag, page));
  let content: React.ReactNode;
  if (loaded.ok) {
    const result = loaded.data;
    content =
      result.items.length === 0 ? (
        <EmptyState
          title={`No posts are tagged #${tag} yet.`}
          action={{ href: "/blog", label: "Browse all posts" }}
        />
      ) : (
        <>
          <ul className="flex flex-col gap-4">
            {result.items.map((post) => (
              <li key={post.id}>
                <PostCard post={post} />
              </li>
            ))}
          </ul>
          <Pagination basePath={basePath} page={result.page} totalPages={result.totalPages} />
        </>
      );
  } else {
    const error = loaded.error;
    content =
      error instanceof ApiError && error.status === 400 ? (
        <EmptyState
          title="That is not a valid tag."
          action={{ href: "/blog", label: "Browse all posts" }}
        />
      ) : (
        <LoadError
          message={`Posts could not be loaded. ${errorMessage(error)}`}
          retryHref={basePath}
        />
      );
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className={ui.h1}>#{tag}</h1>
      {content}
    </div>
  );
}

export async function generateMetadata({
  params,
}: PageProps<"/blog/tags/[tag]">): Promise<Metadata> {
  const tag = safeDecode((await params).tag);
  return { title: `#${tag} · Travel blog` };
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
