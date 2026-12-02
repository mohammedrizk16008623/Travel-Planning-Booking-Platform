import type { PostSort } from "./types";

/** BLG-09: the orders the post list can be sorted in. */
export const SORTS: { value: PostSort; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "popular", label: "Most popular" },
];

export const isPostSort = (value: string | undefined): value is PostSort =>
  SORTS.some((option) => option.value === value);
