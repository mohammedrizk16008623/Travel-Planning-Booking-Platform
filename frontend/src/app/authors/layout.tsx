import { BlogMenu } from "@/features/blog/components/BlogMenu";
import { PlatformFrame } from "@/features/platform/components";

/** Author pages (BLG-12) belong to the blog: same header and links. */
export default function AuthorsLayout({ children }: LayoutProps<"/authors">) {
  return (
    <PlatformFrame>
      <BlogMenu />
      {children}
    </PlatformFrame>
  );
}
