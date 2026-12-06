"use server";

import { updateTag } from "next/cache";
import { requireUser } from "@/features/platform/server";
import { blogTags } from "@/features/blog/api/tags";

/** Moderation changes must also remove cached public posts and author views. */
export async function refreshModeratedContent() {
  await requireUser("/admin/reports", ["admin"]);
  updateTag(blogTags.all);
}
