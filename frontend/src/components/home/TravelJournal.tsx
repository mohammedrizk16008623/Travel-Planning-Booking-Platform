import Link from "next/link";

const snapshots = [
  {
    image: "/art/home/journal-1.webp",
    alt: "Cream and magenta commuter train crossing a sunlit steel bridge framed by cherry blossoms",
    day: "Day 01",
    caption: "Sumida · Morning train",
  },
  {
    image: "/art/home/journal-2.webp",
    alt: "Twilight over traditional Japanese rooftops and the glowing Tokyo Tower",
    day: "Day 02",
    caption: "Minato · Rooftops at dusk",
  },
];

export default function TravelJournal() {
  return (
    <div className="journey-stories relative min-w-0">
      <span id="stories" tabIndex={-1} className="absolute inset-x-0 -top-20 outline-none">
        <span className="sr-only">Travel stories</span>
      </span>
      {/* Painted on the plane's nose (noseTitle.ts); kept here for screen readers */}
      <h3 className="sr-only">Tokyo, day by day</h3>
      <div className="journey-logbook">
        {snapshots.map(({ image, alt, day, caption }) => (
          <Link key={image} href="/blog" className="journey-logbook-page group">
            <div className="overflow-hidden border border-navy/25">
              {/* eslint-disable-next-line @next/next/no-img-element -- local optimized journal snapshot */}
              <img
                src={image}
                width={1024}
                height={768}
                alt={alt}
                loading="lazy"
                decoding="async"
                className="aspect-[4/3] w-full object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.03]"
              />
            </div>
            <p className="mt-2 font-mono text-[0.64rem] uppercase tracking-[0.08em] text-navy/75">
              <span className="block font-bold text-navy">{day}</span>
              {caption}
            </p>
          </Link>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 sm:gap-x-6">
        <Link href="/blog" className="btn-slant text-xs sm:text-sm">
          <span>
            Read travel stories
            <svg aria-hidden viewBox="0 0 20 12" className="h-[0.8em] w-[1.35em]" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M0 6h17M12 1l5 5-5 5" />
            </svg>
          </span>
        </Link>
        <Link href="/blog/new" className="btn-slant-ghost text-xs sm:text-sm">
          Write a story
        </Link>
      </div>
    </div>
  );
}
