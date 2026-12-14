import Link from "next/link";

import type { ReportContentType } from "../types";
import { ui } from "../ui";

/** GEN-10: an admin opens a post, comment, review or trip in moderation, where it can be hidden or deleted. */
export function ModerateLink({ contentType, contentId }: { contentType: ReportContentType; contentId: string }) {
  return (
    <Link href={`/admin/content/${contentType}/${contentId}`} prefetch={false} className={ui.buttonLink}>
      Moderate
    </Link>
  );
}
