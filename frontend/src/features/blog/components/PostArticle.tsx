import { formatDate } from "../format";
import type { PostDetail } from "../types";
import { ui } from "../ui";
import { AuthorLink } from "./AuthorLink";
import { PostImage } from "./PostImage";
import { TagList } from "./TagList";

/** A post's content (BLG-02). Works on the server and in the browser. */
export function PostArticle({ post }: { post: PostDetail }) {
  return (
    <article className="flex flex-col gap-5">
      <header className="flex flex-col gap-2">
        {(post.status === "draft" || post.isHidden) && (
          <div className="flex gap-2">
            {post.status === "draft" && (
              <span className={`${ui.badge} ${ui.badgeDraft}`}>
                Draft (only you can see it)
              </span>
            )}
            {post.isHidden && (
              <span className={`${ui.badge} ${ui.badgeHidden}`}>
                Hidden by a moderator
              </span>
            )}
          </div>
        )}
        <h1 className={ui.h1}>{post.title}</h1>
        <p className="text-sm font-semibold text-navy">
          By <AuthorLink author={post.author} /> · {formatDate(post.date)}
        </p>
        <TagList tags={post.tags} />
      </header>

      {/* The story on one sheet of the poster's cream paper */}
      <div className="panel flex flex-col gap-5 p-5 sm:p-8">
      {post.images.length > 0 && (
        <div
          className={`grid grid-cols-1 gap-3 empty:hidden ${post.images.length > 1 ? "sm:grid-cols-2" : ""}`}
        >
          {post.images.map((image, index) => (
            <PostImage
              key={image.id}
              src={image.url}
              alt={`Image ${index + 1} of ${post.images.length} for “${post.title}”`}
              className="w-full border-[1.5px] border-navy object-cover"
              eager={index === 0}
            />
          ))}
        </div>
      )}

      <div className="whitespace-pre-wrap break-words font-body text-base leading-8 text-ink">{post.body}</div>

      {post.itinerary && (
        <aside className="border-t-[1.5px] border-dashed border-navy/30 pt-4" aria-label="Attached itinerary">
          <p className={ui.label}>Trip itinerary</p>
          <p className="font-display text-lg font-bold italic text-navy">{post.itinerary.title}</p>
          <p className={ui.muted}>
            {post.itinerary.countries.join(", ")} ·{" "}
            {post.itinerary.dayCount} day{post.itinerary.dayCount === 1 ? "" : "s"}
            {post.itinerary.startDate
              ? ` · from ${formatDate(post.itinerary.startDate)}`
              : ""}
          </p>
        </aside>
      )}
      </div>
    </article>
  );
}
