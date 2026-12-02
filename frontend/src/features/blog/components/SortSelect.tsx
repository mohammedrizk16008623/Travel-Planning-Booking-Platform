"use client";

import { SORTS } from "../sorts";
import type { PostSort } from "../types";
import { ui } from "../ui";

/**
 * BLG-09: sort order of the post list. Choosing an option re-sorts the list
 * right away (it submits the surrounding search form), keeping the search.
 */
export function SortSelect({
  id,
  defaultValue,
}: {
  id: string;
  defaultValue: PostSort;
}) {
  return (
    <select
      id={id}
      name="sort"
      defaultValue={defaultValue}
      className={ui.input}
      onChange={(event) => event.currentTarget.form?.requestSubmit()}
    >
      {SORTS.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
