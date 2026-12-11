"use server";

import { updateTag } from "next/cache";
import { blogTags } from "@/features/blog/api/tags";
import { requireUser } from "@/features/platform/server";

export async function refreshModeratedContent() {
  await requireUser("/admin/reports", ["admin"]);
  updateTag(blogTags.all);
}