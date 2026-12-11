"use client";

import { useState } from "react";

import { SORTS } from "../sorts";
import type { PostSort } from "../types";
import { ui } from "../ui";

/**
 * BLG-09: sort order of the post list. Choosing an option re-sorts the list
 * right away (it submits the surrounding search form), keeping the search.
 * "Best match" sends no sort at all, so a keyword search keeps the backend's
 * popularity ranking (and the plain list its newest-first order).
 */
export function SortSelect({
  id,
  defaultValue,
}: {
  id: string;
  defaultValue: PostSort | undefined;
}) {
  const [chosen, setChosen] = useState(Boolean(defaultValue));
  return (
    <select
      id={id}
      // Without a name the empty "Best match" is left out of the URL
      name={chosen ? "sort" : undefined}
      defaultValue={defaultValue ?? ""}
      className={ui.input}
      onChange={(event) => {
        const select = event.currentTarget;
        setChosen(select.value !== "");
        // The form is sent now, before React renders the new name
        if (select.value) select.name = "sort";
        else select.removeAttribute("name");
        select.form?.requestSubmit();
      }}
    >
      <option value="">Best match</option>
      {SORTS.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
