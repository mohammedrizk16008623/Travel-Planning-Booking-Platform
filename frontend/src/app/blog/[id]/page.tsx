import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { settle } from "@/features/blog/api/errors";
import { getPostAsViewer, getPublicPost } from "@/features/blog/api/server";
import { PostArticle } from "@/features/blog/components/PostArticle";
import { PostInteractions } from "@/features/blog/components/PostInteractions";
import { PostSkeleton } from "@/features/blog/components/PostSkeleton";
import { isObjectId } from "@/features/blog/format";
import type { PostDetail } from "@/features/blog/types";
import { ui } from "@/features/blog/ui";

/**
 * BLG-02: a published post. Static with background refresh (ISR, section 9):
 * the cached article is shared by every visitor, and likes, comments and the
 * author's actions load per visitor in client components.
 *
 * A post that is not public (a draft, or hidden by a moderator) is rendered
 * per request with the visitor's login instead (dynamic SSR), so only its
 * author or an admin sees it and it never enters the shared cache.
 */
export default function PostPage({ params }: PageProps<"/blog/[id]">) {
  return (
    <main className={ui.pageNarrow}>
      <Suspense fallback={<PostSkeleton />}>
        <PostContent params={params} />
      </Suspense>
    </main>
  );
}

async function PostContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isObjectId(id)) {
    return <PostNotFound />;
  }

  const post = await getPublicPost(id);
  if (post) {
    return <PostView post={post} />;
  }

  return (
    <Suspense fallback={<PostSkeleton />}>
      <PrivatePost id={id} />
    </Suspense>
  );
}

/** A draft or hidden post, loaded with the visitor's login. */
async function PrivatePost({ id }: { id: string }) {
  const loaded = await settle(getPostAsViewer(id));
  if (!loaded.ok) {
    return <PostNotFound />;
  }
  return <PostView post={loaded.data} />;
}

function PostView({ post }: { post: PostDetail }) {
  return (
    <div className="flex flex-col gap-8">
      <PostArticle post={post} />
      <PostInteractions post={post} />
    </div>
  );
}

function PostNotFound() {
  return (
    <div className={`${ui.card} flex flex-col items-center gap-3 py-10 text-center`}>
      <h1 className={ui.h2}>Post not found</h1>
      <p className={ui.muted}>It may have been deleted, or it is not published.</p>
      <Link href="/blog" className={ui.button}>
        Browse the blog
      </Link>
    </div>
  );
}

export async function generateMetadata({
  params,
}: PageProps<"/blog/[id]">): Promise<Metadata> {
  const { id } = await params;
  const post = isObjectId(id) ? await getPublicPost(id) : null;
  if (!post) {
    return { title: "Travel blog" };
  }
  const description = post.body.replace(/\s+/g, " ").trim().slice(0, 160);
  return {
    title: post.title,
    description,
    openGraph: {
      title: post.title,
      description,
      type: "article",
      authors: [post.author.name],
      tags: post.tags,
    },
  };
}
