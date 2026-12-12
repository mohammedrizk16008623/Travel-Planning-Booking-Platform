"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/features/platform/server";

/**
 * Refresh the editor's previously visited blog pages. Guest requests always
 * read current visibility, even if the editor disconnects before this call.
 */
export async function refreshPostsWithTrips(): Promise<void> {
  await requireUser("/itineraries", ["user"]);
  revalidatePath("/blog/[id]", "page");
}
