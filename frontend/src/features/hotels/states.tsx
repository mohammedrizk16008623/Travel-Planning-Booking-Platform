import Link from "next/link";

import { ui } from "./ui";
import { PageLoading } from "@/components/site/PageLoading";

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <PageLoading label={label} />;
}

/** Star class as text, read out as "4-star hotel" */
export function Stars({ count }: { count: number }) {
  return (
    <p className="font-display text-sm font-extrabold italic tracking-widest text-navy" aria-label={`${count}-star hotel`}>
      {"★".repeat(count)}<span className="text-navy/25">{"★".repeat(Math.max(0, 5 - count))}</span>
    </p>
  );
}

/** Previous / next links (GEN-05) that keep the page's other search parameters */
export function Pagination({ path, params, page, totalPages, pageParam = "page", scroll }: {
  path: string;
  params: Record<string, string | undefined>;
  page: number;
  totalPages: number;
  pageParam?: string;
  /** false keeps the page where it is (paging a list inside a page) */
  scroll?: boolean;
}) {
  if (totalPages <= 1) return null;
  const href = (to: number) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
    if (to > 1) query.set(pageParam, String(to));
    const text = query.toString();
    return text ? `${path}?${text}` : path;
  };
  return (
    <nav aria-label="Pages" className="mt-6 flex items-center justify-center gap-6">
      {page > 1 ? <Link href={href(page - 1)} scroll={scroll} className={ui.ghost}>← Previous</Link> : <span />}
      <span className={ui.label}>Page {page} of {totalPages}</span>
      {page < totalPages ? <Link href={href(page + 1)} scroll={scroll} className={ui.ghost}>Next →</Link> : <span />}
    </nav>
  );
}
