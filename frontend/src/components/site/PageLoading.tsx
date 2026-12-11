import "./PageLoading.css";

/**
 * The site's one loading state: a line of text and three moving dots, nothing
 * else, so a page never shows half of itself while its data comes in. Every
 * feature's Loading fallback and app/loading.tsx render this.
 */
export function PageLoading({ label = "Loading", className = "py-16" }: { label?: string; className?: string }) {
  // Labels are written with or without an ellipsis; the dots stand in for it
  const text = label.replace(/(\.\.\.|…)\s*$/, "");
  return (
    <div role="status" aria-live="polite" className={`flex w-full items-center justify-center ${className}`}>
      <p className="flex items-baseline font-display text-base font-semibold italic tracking-[-0.01em] text-navy/75">
        {text}
        <span aria-hidden className="flex items-baseline text-magenta">
          <span className="page-loading-dot" />
          <span className="page-loading-dot" />
          <span className="page-loading-dot" />
        </span>
      </p>
    </div>
  );
}
