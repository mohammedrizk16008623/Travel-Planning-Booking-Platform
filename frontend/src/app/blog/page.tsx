import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { listPosts } from "@/features/blog/api/server";
import { errorMessage, settle } from "@/features/blog/api/errors";
import { EmptyState } from "@/features/blog/components/EmptyState";
import { LoadError } from "@/features/blog/components/LoginRequired";
import { Pagination } from "@/features/blog/components/Pagination";
import { PostCard } from "@/features/blog/components/PostCard";
import type { PostSort } from "@/features/blog/types";
import { ui } from "@/features/blog/ui";

export const metadata: Metadata = {
  title: "Travel blog",
  description:
    "Read travel stories, tips and itineraries shared by other travellers.",
};

type SearchParams = Record<string, string | string[] | undefined>;

const SORTS: { value: PostSort; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "popular", label: "Most popular" },
];

function readQuery(params: SearchParams) {
  const one = (key: string) => {
    const value = params[key];
    return typeof value === "string" ? value : undefined;
  };
  const q = one("q")?.trim().slice(0, 100) || undefined;
  const sort: PostSort | undefined =
    SORTS.find((option) => option.value === one("sort"))?.value;
  const page = Math.max(1, Math.min(100000, Number.parseInt(one("page") ?? "1", 10) || 1));
  return { q, sort, page };
}

/**
 * BLG-02 / BLG-09: the blog listing and search. Rendered on every request
 * (dynamic SSR, section 9) because it depends on the search and page.
 */
export default function BlogPage({ searchParams }: PageProps<"/blog">) {
  return (
    <main className={ui.page}>
      <div className="mb-6 flex flex-col gap-1">
        <h1 className={ui.h1}>Travel blog</h1>
        <p className={ui.muted}>
          Stories, tips and itineraries from other travellers.
        </p>
      </div>
      <Suspense fallback={<ResultsSkeleton />}>
        <SearchAndResults searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function SearchAndResults({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { q, sort, page } = readQuery(await searchParams);

  const loaded = await settle(listPosts({ q, sort, page }));
  let content: React.ReactNode;
  if (!loaded.ok) {
    content = (
      <LoadError
        message={`Posts could not be loaded. ${errorMessage(loaded.error)}`}
        retryHref={`/blog${q ? `?q=${encodeURIComponent(q)}` : ""}`}
      />
    );
  } else {
    const result = loaded.data;
    if (result.items.length === 0) {
      content = q ? (
        <EmptyState
          title={`No posts match “${q}”.`}
          action={{ href: "/blog", label: "Show all posts" }}
        >
          Try a different word, a place name or an author&apos;s name.
        </EmptyState>
      ) : (
        <EmptyState
          title="No posts yet."
          action={{ href: "/blog/new", label: "Write the first post" }}
        >
          Share your travel story with the community.
        </EmptyState>
      );
    } else {
      content = (
        <>
          <p className={`${ui.muted} mb-3`} role="status">
            {q
              ? `${result.total} result${result.total === 1 ? "" : "s"} for “${q}”`
              : `${result.total} post${result.total === 1 ? "" : "s"}`}
          </p>
          <ul className="flex flex-col gap-4">
            {result.items.map((post) => (
              <li key={post.id}>
                <PostCard post={post} />
              </li>
            ))}
          </ul>
          <Pagination
            basePath="/blog"
            params={{ q, sort }}
            page={result.page}
            totalPages={result.totalPages}
          />
        </>
      );
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <form
        action="/blog"
        role="search"
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
      >
        <div className="flex-1">
          <label htmlFor="blog-q" className={ui.label}>
            Search
          </label>
          <input
            id="blog-q"
            name="q"
            type="search"
            defaultValue={q}
            maxLength={100}
            placeholder="Title, tag or author"
            className={ui.input}
          />
        </div>
        <div>
          <label htmlFor="blog-sort" className={ui.label}>
            Sort by
          </label>
          <select
            id="blog-sort"
            name="sort"
            // Without a choice, searches are ranked by popularity (BLG-09)
            // and the plain list shows the newest first.
            defaultValue={sort ?? (q ? "popular" : "newest")}
            className={ui.input}
          >
            {SORTS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={ui.button}>
          Search
        </button>
        {(q || sort) && (
          <Link href="/blog" className={ui.buttonSecondary}>
            Clear
          </Link>
        )}
      </form>
      {content}
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className={`${ui.skeleton} h-10 w-full`} />
      {[0, 1, 2].map((i) => (
        <div key={i} className={`${ui.skeleton} h-28 w-full`} />
      ))}
      <span className="sr-only">Loading posts…</span>
    </div>
  );
}
