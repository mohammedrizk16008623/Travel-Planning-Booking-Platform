"use client";

import { useState } from "react";

/**
 * A post's uploaded picture (BLG-01). Uploads are served by the backend, so
 * one can go missing (a redeploy, a cleared disk). A missing cover shows an
 * airmail stamp in the Contrail look instead of a broken-image box; a missing
 * gallery picture is left out.
 */
export function PostImage({ src, alt, className, cover = false, eager = false }: { src: string; alt: string; className: string; cover?: boolean; eager?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed && !cover) return null;
  if (failed)
    return (
      <div aria-hidden className={`${className} flex items-center justify-center bg-cream`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/art/flights/airmail.webp" alt="" className="h-3/4 w-auto -rotate-6 object-contain opacity-80" />
      </div>
    );
  return (
    // Uploaded images are served by the backend; sizes vary.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={className} loading={eager ? "eager" : "lazy"} onError={() => setFailed(true)} />
  );
}
