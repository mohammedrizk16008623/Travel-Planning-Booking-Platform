import Link from "next/link";

import type { AuthorRef } from "../types";
import { ui } from "../ui";

/** The author's name, linking to their author page (BLG-12). */
export function AuthorLink({ author }: { author: AuthorRef }) {
  if (!author.id) {
    // Deactivated account (ACC-12): no profile to link to.
    return <span>{author.name}</span>;
  }
  return (
    <Link href={`/authors/${author.id}`} className={ui.link}>
      {author.name}
    </Link>
  );
}
