import { BlogShell } from "@/features/blog/components/BlogShell";

/** Author pages (BLG-12) belong to the blog: same header and links. */
export default function AuthorsLayout({ children }: LayoutProps<"/authors">) {
  return (
    <BlogShell>{children}</BlogShell>
  );
}
