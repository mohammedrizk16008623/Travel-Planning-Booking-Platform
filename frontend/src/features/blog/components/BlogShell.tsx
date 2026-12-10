import type { ReactNode } from "react";
import { SiteShell } from "@/components/site/SiteShell";
import { BlogMenu } from "./BlogMenu";

/**
 * Around every blog and author page: the site's frame with a tall sky band,
 * so the menu, the cream title and the search sit on the sky and the posts
 * on the cream paper below.
 */
export function BlogShell({ children }: { children: ReactNode }) {
  return (
    <SiteShell band="tall" menu={<BlogMenu />}>
      {children}
    </SiteShell>
  );
}
