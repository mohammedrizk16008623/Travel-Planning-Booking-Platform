"use server";

/**
 * After a post, comment, like or image changes, the cached post and author
 * pages are refreshed at once, so the user sees their own change.
 */
import { updateTag } from "next/cache";

import { blogTags } from "./tags";

const ID = /^[a-f0-9]{24}$/i;

export async function refreshBlogPages(ids: {
  postId?: string;
  authorId?: string | null;
}): Promise<void> {
  if (ids.postId && ID.test(ids.postId)) {
    updateTag(blogTags.post(ids.postId));
  }
  if (ids.authorId && ID.test(ids.authorId)) {
    updateTag(blogTags.author(ids.authorId));
  }
}
