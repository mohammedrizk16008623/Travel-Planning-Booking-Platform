import Link from "next/link";

import { ui } from "../ui";

/**
 * The blog's own links, under the site header (PlatformFrame): Contrail's
 * section mark (an italic title over a stepped magenta rule) and small
 * upright uppercase links.
 */
export function BlogMenu() {
  return (
    <nav aria-label="Stories" className="border-b-[1.5px] border-navy/20 bg-cream-light">
      <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-8">
        <Link
          href="/blog"
          className="flex items-center gap-2 font-display text-lg font-extrabold italic tracking-[-0.02em] text-navy hover:text-magenta-deep"
        >
          Stories
          <svg aria-hidden viewBox="0 0 100 12" preserveAspectRatio="none" className="h-3 w-10 text-magenta">
            <path
              d="M0 10 H55 L62 2 H100"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </Link>
        <Link href="/blog" className={ui.buttonLink}>
          All stories
        </Link>
        <Link href="/blog/mine" className={ui.buttonLink}>
          My posts
        </Link>
        <Link href="/blog/new" className={`${ui.button} ml-auto`}>
          Write a post
        </Link>
      </div>
    </nav>
  );
}
