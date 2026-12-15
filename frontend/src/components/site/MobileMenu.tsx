"use client";

// Small screens: the site's links on one calm full-screen sheet of cream paper,
// with the hero's clouds along its foot. A real <dialog>, so the page behind
// is inert, Escape closes it and the focus comes back to the button.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CloudDeck } from "./SkyBackdrop";
import type { NavLink } from "./navSession";
import "./MobileMenu.css";

/** Is this the link to the open page (or to the section it is in)? */
const isOpen = (href: string, path: string) => !href.includes("#") && (path === href || path.startsWith(`${href}/`));

export function MobileMenu({
  open,
  onClose,
  links,
  own,
  account,
}: {
  open: boolean;
  onClose: () => void;
  links: readonly NavLink[];
  /** The signed-in person's own places */
  own: readonly NavLink[];
  /** Sign in, or the account page; null until the session is known */
  account: NavLink | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [path, setPath] = useState("");

  useEffect(() => {
    const el = dialog.current;
    if (!el || !open) return;
    setPath(window.location.pathname);
    el.showModal();
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    // Wide enough for the bar's own links: the sheet has nothing to add
    const wide = window.matchMedia("(width >= 64rem)");
    const widen = () => wide.matches && onClose();
    wide.addEventListener("change", widen);
    return () => {
      wide.removeEventListener("change", widen);
      root.style.overflow = before;
      el.close();
    };
  }, [open, onClose]);

  return (
    <dialog ref={dialog} id="mobile-menu" aria-label="Menu" className="menu-sheet" onClose={onClose}>
      <div className="menu-top">
        <Link href="/" onClick={onClose} className="menu-mark">contrail</Link>
        <button type="button" autoFocus className="menu-close" onClick={onClose}>
          Close
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <nav aria-label="Menu" className="menu-body">
        <ul className="menu-links">
          {links.map((link) => (
            <li key={link.href}>
              <a href={link.href} onClick={onClose} aria-current={isOpen(link.href, path) ? "page" : undefined}>{link.label}</a>
            </li>
          ))}
        </ul>
        {own.length > 0 && (
          <ul className="menu-own">
            {own.map((link) => (
              <li key={link.href}>
                <Link href={link.href} onClick={onClose} aria-current={isOpen(link.href, path) ? "page" : undefined}>{link.label}</Link>
              </li>
            ))}
          </ul>
        )}
        {account && (
          <Link href={account.href} onClick={onClose} className="btn-slant menu-account"><span>{account.label}</span></Link>
        )}
      </nav>

      <CloudDeck className="menu-clouds" />
    </dialog>
  );
}
