import Link from "next/link";

import { formatDate, plural } from "../format";
import type { PostSummary } from "../types";
import { ui } from "../ui";
import { AuthorLink } from "./AuthorLink";
import { TagList } from "./TagList";

/** One post in a list (BLG-02): title, author, date, excerpt, tags, counts. */
export function PostCard({ post }: { post: PostSummary }) {
  return (
    <article className={`${ui.card} flex flex-col gap-3 sm:flex-row`}>
      {post.coverImageUrl && (
        // Uploaded images are served by the backend; sizes vary.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={post.coverImageUrl}
          alt=""
          className="h-40 w-full border-[1.5px] border-navy object-cover sm:h-28 sm:w-40"
          loading="lazy"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h2 className={ui.h2}>
          <Link href={`/blog/${post.id}`} className="hover:underline">
            {post.title}
          </Link>
        </h2>
        <p className={ui.muted}>
          <AuthorLink author={post.author} /> · {formatDate(post.date)}
        </p>
        <p className="line-clamp-3 text-sm leading-6 text-ink">
          {post.excerpt}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TagList tags={post.tags} />
          <p className={ui.muted}>
            {plural(post.likeCount, "like")} ·{" "}
            {plural(post.commentCount, "comment")}
          </p>
        </div>
      </div>
    </article>
  );
}
