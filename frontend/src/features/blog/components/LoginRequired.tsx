import Link from "next/link";

import { loginHref } from "../format";
import { ui } from "../ui";

/** Shown instead of a page that needs a logged-in registered user. */
export function LoginRequired({
  returnTo,
  message = "Please log in to continue.",
}: {
  returnTo: string;
  message?: string;
}) {
  return (
    <div className={`${ui.card} flex flex-col items-center gap-3 py-10 text-center`}>
      <p className="font-medium">{message}</p>
      <Link href={loginHref(returnTo)} className={ui.button}>
        Log in
      </Link>
    </div>
  );
}

/** Shown when the user is logged in but their role cannot use this page. */
export function NotAllowed({ message }: { message: string }) {
  return (
    <div className={`${ui.card} flex flex-col items-center gap-3 py-10 text-center`}>
      <p className="font-medium">{message}</p>
      <Link href="/blog" className={ui.buttonSecondary}>
        Back to the blog
      </Link>
    </div>
  );
}

/** Shown when the backend could not be reached or failed. */
export function LoadError({ message, retryHref }: { message: string; retryHref: string }) {
  return (
    <div role="alert" className={`${ui.alertError} flex flex-wrap items-center justify-between gap-3`}>
      <span>{message}</span>
      <Link href={retryHref} className={ui.buttonSecondary}>
        Try again
      </Link>
    </div>
  );
}
