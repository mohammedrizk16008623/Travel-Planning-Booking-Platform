"use server";

import { updateTag } from "next/cache";

import { blogTags } from "@/features/blog/api/tags";
import { requireUser } from "@/features/platform/server";

/**
 * ITN-20, BLG-13: a blog post shows its attached trip's title, countries and
 * dates, and public posts are cached. After a trip is made private, edited or
 * deleted they are read again, so nobody is shown the old trip.
 */
export async function refreshPostsWithTrips(): Promise<void> {
  await requireUser("/itineraries", ["user"]);
  updateTag(blogTags.all);
}
