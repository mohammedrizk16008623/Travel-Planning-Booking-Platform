import Link from "next/link";

import { ui } from "../ui";

/** The blog's small menu, shown above every blog page and author page. */
export function BlogMenu() {
  return (
    <nav aria-label="Blog" className="border-b border-zinc-200 dark:border-zinc-800">
      <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm sm:px-6">
        <Link href="/blog" className="font-semibold">
          Travel blog
        </Link>
        <Link href="/blog/mine" className={ui.link}>
          My posts
        </Link>
        <Link href="/blog/new" className={`${ui.button} ml-auto py-1.5`}>
          Write a post
        </Link>
      </div>
    </nav>
  );
}
