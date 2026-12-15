"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import type { MenuLink } from "./SiteShell";

/**
 * A section's links with the open page underlined. On a phone they stay on one
 * line that scrolls sideways, starting at the open page.
 */
export function SectionLinks({ links }: { links: readonly MenuLink[] }) {
  const pathname = usePathname();
  const current = links
    .filter((link) => pathname === link.href || pathname.startsWith(`${link.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return <SectionLinkList links={links} current={current} />;
}

export function SectionLinkList({ links, current }: { links: readonly MenuLink[]; current?: string }) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const item = list.current?.querySelector<HTMLElement>("[aria-current]");
    if (item && list.current) list.current.scrollLeft = item.offsetLeft - 16;
  }, [current]);
  return (
    <ul ref={list} className="relative -mx-4 flex min-w-0 items-center gap-x-6 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:gap-y-1 sm:overflow-visible sm:px-0">
      {links.map((link) => (
        <li key={link.href} className="shrink-0">
          <Link
            href={link.href}
            prefetch={false}
            aria-current={link.href === current ? "page" : undefined}
            className="block whitespace-nowrap border-b-2 border-transparent py-2 transition-colors hover:border-cream-light/70 aria-[current=page]:border-magenta"
          >
            {link.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}
