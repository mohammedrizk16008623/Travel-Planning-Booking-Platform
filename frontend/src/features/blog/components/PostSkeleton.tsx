import { PageLoading } from "@/components/site/PageLoading";

/** Shown while a post loads. */
export function PostSkeleton() {
  return <PageLoading label="Loading the post" />;
}
