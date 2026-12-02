import { BlogMenu } from "@/features/blog/components/BlogMenu";

/** Author pages (BLG-12) belong to the blog, so they show the same menu. */
export default function AuthorsLayout({ children }: LayoutProps<"/authors">) {
  return (
    <div className="flex flex-1 flex-col">
      <BlogMenu />
      {children}
    </div>
  );
}
