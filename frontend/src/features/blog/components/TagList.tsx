import Link from "next/link";

import { ui } from "../ui";

/** A post's tags, each linking to its tag page (BLG-08). */
export function TagList({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Tags">
      {tags.map((tag) => (
        <li key={tag}>
          <Link href={`/blog/tags/${encodeURIComponent(tag)}`} className={ui.tag}>
            #{tag}
          </Link>
        </li>
      ))}
    </ul>
  );
}
