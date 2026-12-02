import Link from "next/link";

import { ui } from "@/features/blog/ui";

/** The blog section: a small menu above every blog page. */
export default function BlogLayout({ children }: LayoutProps<"/blog">) {
  return (
    <div className="flex flex-1 flex-col">
      <nav
        aria-label="Blog"
        className="border-b border-zinc-200 dark:border-zinc-800"
      >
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
      {children}
    </div>
  );
}
