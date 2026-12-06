"use server";
import { updateTag } from "next/cache";
import { blogTags } from "@/features/blog/api/tags";
import { requireUser } from "@/features/platform/server";

export async function refreshAccountVisibility() {
  await requireUser("/admin/accounts", ["admin"]);
  updateTag(blogTags.all);
}
