import { ui } from "../ui";

/** Shown while a post loads. */
export function PostSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className={`${ui.skeleton} h-9 w-3/4`} />
      <div className={`${ui.skeleton} h-4 w-1/3`} />
      <div className={`${ui.skeleton} h-48 w-full`} />
      <span className="sr-only">Loading post…</span>
    </div>
  );
}
