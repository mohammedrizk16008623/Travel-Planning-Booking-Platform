"use client"; // Error boundaries must be Client Components

import { BlogError } from "@/features/blog/components/BlogError";

/** A blog page failed to load (GEN-16). */
export default function BlogErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return <BlogError retry={retry} />;
}
