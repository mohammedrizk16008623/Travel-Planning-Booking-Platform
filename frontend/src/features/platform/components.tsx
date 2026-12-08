import Link from "next/link";
import type { ReactNode } from "react";
import { ui } from "./ui";

export function PlatformFrame({ children }: { children: ReactNode }) {
  return <div className="min-h-screen bg-slate-50 text-slate-900 [color-scheme:light]">
    <a href="#main-content" className="sr-only focus:not-sr-only focus:block focus:p-3">Skip to content</a>
    <header className="border-b border-slate-200 bg-white">
      <nav aria-label="Account navigation" className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-5 sm:px-8">
        <Link href="/account" className="text-lg font-bold tracking-tight text-sky-900">Travel Platform<span className="ml-3 text-xs font-normal text-slate-500">YOUR NEXT CHAPTER</span></Link>
        <div className="flex gap-5 text-sm font-semibold"><Link href="/itineraries">Trips</Link><Link href="/blog">Travel stories</Link><Link href="/account">My account</Link></div>
      </nav>
    </header>
    <div id="main-content">{children}</div>
  </div>;
}

export function Loading() { return <p className={ui.muted} role="status">Loading your workspace…</p>; }
