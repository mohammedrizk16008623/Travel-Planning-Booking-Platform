import { BlogMenu } from "@/features/blog/components/BlogMenu";

/** The blog section: a small menu above every blog page. */
export default function BlogLayout({ children }: LayoutProps<"/blog">) {
  return (
    <div className="flex flex-1 flex-col">
      <BlogMenu />
      {children}
    </div>
  );
}
