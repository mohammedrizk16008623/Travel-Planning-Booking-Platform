"use client";

// "Where to land": the travel papers that spill out of the suitcase under the
// clouds (HeroShot.tsx drops it, paperMotion.ts moves them), one per place to go.
// Hovering one straightens and lifts it; picking one writes its city huge in
// the sky behind (SkyWord) and shows its two bookings, which go back up to the
// search with it filled in.
//
// Wide windows: laid out on the open case where they settle, tilted, swaying
// a little. Narrow ones (under 5:4): a row to swipe through, over the case.
//
// Each paper is its painted art (docs/image-prompts-batch5.md, cut out by
// tools/papers.py), or drawn in CSS until its art is in; the buttons stay HTML.
import type { CSSProperties } from "react";
import { airportByCode, type Airport } from "@/data/airports";
import { PAPERS, holdPaper, pick, usePicked, type Paper } from "./paperMotion";
import { getTrip, setTrip } from "./trip";

function fly(to: Airport) {
  const { from } = getTrip();
  setTrip(to === from ? { tab: "flight", field: "to" } : { tab: "flight", to, field: "to" });
  pick(null);
}
function stay(at: Airport) {
  setTrip({ tab: "hotel", stay: at });
  pick(null);
}

export default function Papers({ shown }: { shown: boolean }) {
  const picked = usePicked();
  return (
    <div inert={!shown} className="pointer-events-none absolute inset-0 z-[7] *:pointer-events-auto">
      <h2 className="sr-only">Where to land</h2>

      {/* Wide: where they settled */}
      <ul className="hidden [@media(min-aspect-ratio:5/4)]:contents">
        {PAPERS.map((paper, i) => (
          <li
            key={paper.code}
            ref={(el) => {
              holdPaper(i, el);
              return () => holdPaper(i, null);
            }}
            className="absolute"
            style={{
              left: "var(--x)",
              top: "var(--y)",
              width: "var(--w)",
              opacity: 0,
              transform: "translate(-50%, -50%) translate(var(--dx, 0), var(--dy, 0)) rotate(var(--r, 0)) scale(var(--s, 1))",
              zIndex: picked === paper.code ? 2 : 1,
            }}
          >
            <Piece paper={paper} picked={picked === paper.code} />
          </li>
        ))}
      </ul>

      {/* Narrow: a row to swipe */}
      <ul style={{ opacity: "var(--papers)" }} className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 items-center snap-x snap-mandatory gap-6 overflow-x-auto px-[18vw] py-10 [@media(min-aspect-ratio:5/4)]:hidden">
        {PAPERS.map((paper) => (
          <li key={paper.code} className="w-[64vw] shrink-0 snap-center">
            <Piece paper={paper} picked={picked === paper.code} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Piece({ paper, picked }: { paper: Paper; picked: boolean }) {
  const place = airportByCode(paper.code);
  if (!place) return null;
  return (
    <div className="relative">
      <button
        type="button"
        aria-pressed={picked}
        aria-label={`${place.city}, ${place.country}`}
        onClick={() => pick(picked ? null : paper.code)}
        className={`@container block w-full cursor-pointer rotate-(--tilt) transition-[rotate,translate,scale,filter] duration-300 ease-out drop-shadow-[0_6px_6px_rgb(35_42_77/0.25)] hover:rotate-0 hover:-translate-y-2 hover:scale-108 hover:drop-shadow-[0_14px_12px_rgb(35_42_77/0.3)] focus-visible:rotate-0 ${picked ? "rotate-0 -translate-y-2 scale-108" : ""}`}
        style={{ "--tilt": `${paper.tilt}deg` } as CSSProperties}
      >
        <Art paper={paper} place={place} />
      </button>
      {picked && (
        <div className="absolute left-1/2 top-full z-10 mt-4 flex -translate-x-1/2 gap-3 whitespace-nowrap text-sm">
          <a href="#plan" className="btn-slant" onClick={() => fly(place)}>
            <span>Fly there</span>
          </a>
          <a href="#plan" className="btn-slant" onClick={() => stay(place)}>
            <span>Stay there</span>
          </a>
        </div>
      )}
    </div>
  );
}

// The painted paper, or a placeholder (one look per kind, in the palette)
function Art({ paper, place }: { paper: Paper; place: Airport }) {
  if (paper.art) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- painted art, already sized and cut out
      <img
        alt=""
        src={`/art/papers/${paper.code}.webp`}
        width={paper.art[0]}
        height={paper.art[1]}
        draggable={false}
        decoding="async"
        className="block h-auto w-full select-none"
      />
    );
  }
  switch (paper.kind) {
    case "sticker":
      return (
        <span className="flex aspect-[4/3] w-full flex-col items-center justify-center rounded-[42%] border-[3px] border-navy bg-cream-light text-navy">
          <span className="font-display text-[13cqw] font-extrabold uppercase italic leading-none tracking-[-0.02em]">{place.city}</span>
          <span className="mt-1 font-display text-[6cqw] font-bold tracking-[0.25em] text-navy-soft">{paper.code}</span>
        </span>
      );
    case "stamp":
      return (
        <span className="block aspect-[4/5] w-full bg-cream-light p-[7%] [mask:radial-gradient(circle_at_50%_50%,#000_62%,transparent_64%)_0_0/12%_10%_round,linear-gradient(#000,#000)_50%_50%/88%_90%_no-repeat]">
          <span className="flex h-full flex-col justify-between bg-sky p-[8%] text-cream">
            <span className="font-display text-[14cqw] font-extrabold leading-none">{paper.code}</span>
            <span className="font-display text-[9cqw] font-bold uppercase tracking-[0.12em]">{place.city}</span>
          </span>
        </span>
      );
    case "postcard":
      return (
        <span className="grid aspect-[3/2] w-full grid-cols-[1.3fr_1fr] gap-[6%] border border-navy/20 bg-cream-light p-[6%] text-left text-navy">
          <span className="flex flex-col justify-end rounded-sm bg-lavender-light p-[8%]">
            <span className="font-display text-[4.3cqw] font-bold uppercase tracking-[0.2em] text-navy-soft">Greetings from</span>
            <span className="font-display text-[10cqw] font-extrabold italic leading-none">{place.city}</span>
          </span>
          <span className="flex flex-col gap-[14%] pt-[30%]">
            <span className="block h-px bg-navy/40" />
            <span className="block h-px bg-navy/40" />
            <span className="block h-px bg-navy/40" />
          </span>
        </span>
      );
    case "tag":
      return (
        <span className="relative flex aspect-[1/2] w-full flex-col items-center justify-end rounded-t-[30%] rounded-b-md border-2 border-navy bg-cream pb-[18%] text-navy">
          <span aria-hidden className="absolute left-1/2 top-[10%] size-[18%] -translate-x-1/2 rounded-full border-2 border-navy bg-sky" />
          <span className="font-display text-[22cqw] font-extrabold leading-none tracking-[-0.03em] [writing-mode:vertical-rl] rotate-180">{paper.code}</span>
        </span>
      );
  }
}

/** The picked city's name, huge in the sky behind the papers (StoryCanvas.tsx
 * puts it between the sky and the canvas, so the plane flies in front of it) */
export function SkyWord() {
  const picked = usePicked();
  const place = picked ? airportByCode(picked) : null;
  return (
    <div className="absolute inset-0 flex items-center justify-center overflow-hidden" style={{ opacity: "var(--papers)" }}>
      <p
        key={place?.code ?? "none"}
        className="font-display text-[22vw] font-extrabold uppercase italic leading-none tracking-[-0.05em] text-cream-light/55 transition-opacity duration-500 starting:opacity-0"
      >
        {place?.city ?? ""}
      </p>
    </div>
  );
}
