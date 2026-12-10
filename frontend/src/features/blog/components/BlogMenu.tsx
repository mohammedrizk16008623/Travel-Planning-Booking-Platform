import { SectionMenu } from "@/components/site/SiteShell";

const LINKS = [
  { href: "/blog", label: "Travel blog" },
  { href: "/blog/mine", label: "My posts" },
] as const;

/** The blog's small menu, up in the sky band above every blog and author page. */
export function BlogMenu() {
  return <SectionMenu label="Blog" links={LINKS} action={{ href: "/blog/new", label: "Write a post" }} width="max-w-4xl sm:px-6" />;
}
