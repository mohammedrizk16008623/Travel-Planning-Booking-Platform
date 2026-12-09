import { BlogMenu } from "@/features/blog/components/BlogMenu";
import { PlatformFrame } from "@/features/platform/components";

/** The blog section: the shared site header, then the blog's own links. */
export default function BlogLayout({ children }: LayoutProps<"/blog">) {
  return (
    <PlatformFrame>
      <BlogMenu />
      {children}
    </PlatformFrame>
  );
}
