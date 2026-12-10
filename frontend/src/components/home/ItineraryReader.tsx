"use client";

// The Tokyo itinerary opened flat to read, like a folded newspaper laid on a
// table: one page at a time at a readable size (click to look closer, the
// view follows the pointer), or the whole Z-fold spread with its creases.
// The pages are the same print as the 3D brochure (brochurePrint.ts); their
// words are also in the markup for screen readers.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { isLowEnd } from "@/components/scene/perfTier";
import { EDITION, PAGES, printBrochure } from "./brochurePrint";
import "./ItineraryReader.css";

type ReaderProps = {
  /** The page to show, or null when closed */
  page: number | null;
  onPage: (page: number) => void;
  onClose: () => void;
};

let pageUrls: Promise<string[]> | null = null;
function loadPages() {
  pageUrls ??= printBrochure(isLowEnd() ? 1024 : 2048).then((canvases) =>
    Promise.all(
      canvases.map(
        (canvas) =>
          new Promise<string>((resolve, reject) =>
            canvas.toBlob((blob) => (blob ? resolve(URL.createObjectURL(blob)) : reject(new Error("toBlob"))), "image/webp", 0.92),
          ),
      ),
    ),
  );
  return pageUrls;
}

export default function ItineraryReader({ page, onPage, onClose }: ReaderProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [urls, setUrls] = useState<string[]>([]);
  const [spread, setSpread] = useState(false);
  // Where the page is magnified, kept with the page it was on
  const [magnified, setZoom] = useState<{ page: number; x: number; y: number } | null>(null);
  const open = page !== null;
  const at = page ?? 0;
  const zoom = magnified && magnified.page === at && !spread ? magnified : null;

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      loadPages().then(setUrls, () => setUrls([]));
    } else if (!open && d.open) d.close();
  }, [open]);

  const close = () => {
    setSpread(false);
    setZoom(null);
    onClose();
  };

  const go = (step: number) => onPage((at + step + PAGES.length) % PAGES.length);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="reader-title"
      className="reader"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
      onKeyDown={(event) => {
        if (spread) return;
        if (event.key === "ArrowRight") go(1);
        else if (event.key === "ArrowLeft") go(-1);
      }}
    >
      {open && (
        <div className="reader-sheet">
          <header className="reader-head">
            <div>
              <h2 id="reader-title" className="reader-masthead font-display font-extrabold uppercase italic">
                {EDITION.masthead}
              </h2>
            </div>
            <div className="reader-tools">
              <div role="group" aria-label="View" className="reader-toggle">
                <button type="button" aria-pressed={!spread} onClick={() => setSpread(false)}>
                  Page
                </button>
                <button type="button" aria-pressed={spread} onClick={() => setSpread(true)}>
                  Whole spread
                </button>
              </div>
              <button type="button" className="reader-close" aria-label="Close the itinerary" onClick={close}>
                <svg aria-hidden viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M3 3l10 10M13 3L3 13" />
                </svg>
              </button>
            </div>
          </header>

          {spread ? (
            <div className="reader-spread" aria-label="The whole itinerary, unfolded">
              {PAGES.map((p, i) => (
                <button
                  key={p.label}
                  type="button"
                  className="reader-spread-page"
                  style={{ "--lean": i % 2 ? "-1" : "1" } as CSSProperties}
                  aria-label={`Read page ${i + 1}: ${p.label}`}
                  onClick={() => {
                    onPage(i);
                    setSpread(false);
                  }}
                >
                  {urls[i] ? (
                    // eslint-disable-next-line @next/next/no-img-element -- printed in the browser (blob URL)
                    <img src={urls[i]} alt="" width={2048} height={2048} />
                  ) : (
                    <span className="reader-blank" />
                  )}
                </button>
              ))}
            </div>
          ) : (
            <div className="reader-stage">
              <button type="button" className="reader-turn" aria-label="Previous page" onClick={() => go(-1)}>
                <svg aria-hidden viewBox="0 0 20 12" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M20 6H3M8 1L3 6l5 5" />
                </svg>
              </button>
              <figure
                key={at}
                className={`reader-page ${zoom ? "is-zoomed" : ""}`}
                style={zoom ? ({ "--zx": `${zoom.x * 100}%`, "--zy": `${zoom.y * 100}%` } as CSSProperties) : undefined}
                onClick={(event) => {
                  const r = event.currentTarget.getBoundingClientRect();
                  const point = { x: (event.clientX - r.left) / r.width, y: (event.clientY - r.top) / r.height };
                  setZoom(zoom ? null : { page: at, ...point });
                }}
                onPointerMove={(event) => {
                  if (!zoom) return;
                  const r = event.currentTarget.getBoundingClientRect();
                  setZoom({ page: at, x: (event.clientX - r.left) / r.width, y: (event.clientY - r.top) / r.height });
                }}
              >
                {urls[at] ? (
                  // eslint-disable-next-line @next/next/no-img-element -- printed in the browser (blob URL)
                  <img src={urls[at]} alt="" width={2048} height={2048} />
                ) : (
                  <span className="reader-blank" />
                )}
                <PageText index={at} />
                <figcaption className="sr-only">{PAGES[at].label}</figcaption>
              </figure>
              <button type="button" className="reader-turn" aria-label="Next page" onClick={() => go(1)}>
                <svg aria-hidden viewBox="0 0 20 12" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M0 6h17M12 1l5 5-5 5" />
                </svg>
              </button>
            </div>
          )}

          <footer className="reader-foot">
            <ol className="reader-thumbs" aria-label="Pages">
              {PAGES.map((p, i) => (
                <li key={p.label}>
                  <button
                    type="button"
                    aria-current={!spread && i === at ? "page" : undefined}
                    onClick={() => {
                      onPage(i);
                      setSpread(false);
                    }}
                  >
                    <span className="font-mono">{String(i + 1).padStart(2, "0")}</span>
                    {p.label.split(" · ")[1]}
                  </button>
                </li>
              ))}
            </ol>
          </footer>
        </div>
      )}
    </dialog>
  );
}

/** The page's words, for screen readers (the print is an image) */
function PageText({ index }: { index: number }) {
  return (
    <div className="sr-only">
      {PAGES[index].days.map((day) => (
        <section key={day.kicker}>
          <h3>
            {day.kicker}: {day.title}
          </h3>
          <p>{day.dek}</p>
          <ul>
            {day.stops.map((s) => (
              <li key={s.time}>
                {s.time}, {s.place}: {s.note}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {index === PAGES.length - 1 && <p>Book this trip: flights, four nights and every stop above, planned in one place.</p>}
    </div>
  );
}
