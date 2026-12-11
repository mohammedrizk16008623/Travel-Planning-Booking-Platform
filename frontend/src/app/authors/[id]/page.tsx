import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { getAuthorPage } from "@/features/blog/api/server";
import { EmptyState } from "@/features/blog/components/EmptyState";
import { Pagination } from "@/features/blog/components/Pagination";
import { PostCard } from "@/features/blog/components/PostCard";
import { formatDate, isObjectId } from "@/features/blog/format";
import { ui } from "@/features/blog/ui";
import { PageLoading } from "@/components/site/PageLoading";

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * BLG-12: a public author page — name, join date, published posts and public
 * itineraries. Static with background refresh (ISR, section 9).
 */
export default function AuthorPage({ params, searchParams }: PageProps<"/authors/[id]">) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<PageLoading label="Loading the author" />}>
        <AuthorContent params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const pageNumber = (value: unknown) =>
  Math.max(1, Number.parseInt(String(value ?? "1"), 10) || 1);

async function AuthorContent({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const postsPage = pageNumber(query.postsPage);
  const itinerariesPage = pageNumber(query.itinerariesPage);

  const author = isObjectId(id)
    ? await getAuthorPage(id, postsPage, itinerariesPage)
    : null;

  if (!author) {
    return (
      <EmptyState
        title="This author could not be found."
        action={{ href: "/blog", label: "Browse the blog" }}
      >
        The account may have been closed.
      </EmptyState>
    );
  }

  const basePath = `/authors/${author.id}`;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className={ui.h1}>{author.name}</h1>
        <p className={ui.muted}>Member since {formatDate(author.joinedAt)}</p>
      </header>

      <section aria-labelledby="author-posts" className="flex flex-col gap-4">
        <h2 id="author-posts" className={ui.h2}>
          Posts ({author.posts.total})
        </h2>
        {author.posts.items.length === 0 ? (
          <p className={ui.muted}>{author.name} has not published any posts yet.</p>
        ) : (
          <ul className="flex flex-col gap-4">
            {author.posts.items.map((post) => (
              <li key={post.id}>
                <PostCard post={post} />
              </li>
            ))}
          </ul>
        )}
        <Pagination
          basePath={basePath}
          params={{
            itinerariesPage: itinerariesPage > 1 ? String(itinerariesPage) : undefined,
          }}
          pageParam="postsPage"
          page={author.posts.page}
          totalPages={author.posts.totalPages}
        />
      </section>

      <section aria-labelledby="author-itineraries" className="flex flex-col gap-4">
        <h2 id="author-itineraries" className={ui.h2}>
          Public itineraries ({author.publicItineraries.total})
        </h2>
        {author.publicItineraries.items.length === 0 ? (
          <p className={ui.muted}>No public itineraries yet.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {author.publicItineraries.items.map((itinerary) => (
              <li key={itinerary.id} className={ui.card}>
                <p className="font-medium">{itinerary.title}</p>
                <p className={ui.muted}>
                  {itinerary.countries.join(", ")} · {itinerary.dayCount} day
                  {itinerary.dayCount === 1 ? "" : "s"}
                </p>
              </li>
            ))}
          </ul>
        )}
        <Pagination
          basePath={basePath}
          params={{ postsPage: postsPage > 1 ? String(postsPage) : undefined }}
          pageParam="itinerariesPage"
          page={author.publicItineraries.page}
          totalPages={author.publicItineraries.totalPages}
        />
      </section>

      <Link href="/blog" className={ui.link}>
        ← Back to the blog
      </Link>
    </div>
  );
}

export async function generateMetadata({
  params,
}: PageProps<"/authors/[id]">): Promise<Metadata> {
  const { id } = await params;
  const author = isObjectId(id) ? await getAuthorPage(id) : null;
  return author
    ? {
        title: `${author.name} · Travel blog`,
        description: `Travel posts and public itineraries by ${author.name}.`,
      }
    : { title: "Author · Travel blog" };
}
