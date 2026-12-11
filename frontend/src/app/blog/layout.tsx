import { BlogShell } from "@/features/blog/components/BlogShell";

/** The blog section: the shared site header, then the blog's own links. */
export default function BlogLayout({ children }: LayoutProps<"/blog">) {
  return (
    <BlogShell>{children}</BlogShell>
  );
}
