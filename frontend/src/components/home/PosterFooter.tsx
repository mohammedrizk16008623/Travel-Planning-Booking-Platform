// The footer: the trip's last boarding pass, torn along its perforation. The
// main coupon carries the route and the site's links; the
// stub carries the flight status, the stamp and a barcode. It lies straight on
// the page's cream, full width.
import Link from "next/link";
import "./PosterFooter.css";

const COLUMNS = [
  {
    heading: "Plan",
    links: [
      { href: "/#plan", label: "World map" },
      { href: "/#trips", label: "Featured routes" },
      { href: "/#unfolded", label: "Itineraries" },
      { href: "/flights", label: "Find a flight" },
      { href: "/hotels", label: "Find a hotel" },
    ],
  },
  {
    heading: "Stories",
    links: [
      { href: "/blog", label: "Travel stories" },
      { href: "/blog/new", label: "Write a story" },
      { href: "/blog/mine", label: "My posts" },
    ],
  },
  {
    heading: "Account",
    links: [
      { href: "/login", label: "Sign in" },
      { href: "/register", label: "Create account" },
      { href: "/account", label: "My account" },
    ],
  },
];

// The printed details, the way a real pass lines them up
const FIELDS = [
  { label: "Passenger", value: "You" },
  { label: "Flight", value: "CT 2026" },
  { label: "Gate", value: "Open" },
  { label: "Seat", value: "Window" },
  { label: "Boards", value: "Now" },
];

// A barcode drawn from a fixed code, so it is the same on every render
const CODE = "CONTRAIL-CT2026-SEQ001-ANYWHERE";
const BARS = (() => {
  const bars: { x: number; w: number }[] = [];
  let x = 0;
  for (let i = 0; i < CODE.length; i++) {
    const c = CODE.charCodeAt(i);
    for (let k = 0; k < 3; k++) {
      const w = 1 + ((c >> k) & 1) + ((c >> (k + 3)) & 1);
      bars.push({ x, w });
      x += w + 1 + ((c >> (k + 1)) & 1);
    }
  }
  return { bars, width: x };
})();

function Plane({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z" />
    </svg>
  );
}

export default function PosterFooter() {
  return (
    <footer className="pass-footer">
      <div className="pass-apron">
        {/* Great-circle routes behind the pass */}
        <svg className="pass-routes" viewBox="0 0 1200 420" preserveAspectRatio="none" aria-hidden>
          <path d="M-40 330 C 260 120, 620 90, 1240 250" />
          <path d="M-40 90 C 380 260, 760 330, 1240 120" />
          <path d="M120 460 C 380 250, 820 230, 1100 -40" />
        </svg>

        <div className="pass-wrap">
          <article className="pass" aria-label="Contrail boarding pass">
            {/* The main coupon */}
            <div className="pass-main">
              <header className="pass-band">
                <Link href="/" className="pass-logo">
                  contrail
                </Link>
                <span className="pass-kind">Boarding pass</span>
              </header>

              <div className="pass-body">
                <div className="pass-route">
                  <div>
                    <p className="pass-label">From</p>
                    <p className="pass-code">CAI</p>
                    <p className="pass-city">Cairo · where you are</p>
                  </div>
                  <div className="pass-path" aria-hidden>
                    <span className="pass-dot" />
                    <span className="pass-dash" />
                    <Plane className="pass-plane" />
                    <span className="pass-dash" />
                    <span className="pass-dot is-end" />
                  </div>
                  <div className="pass-to">
                    <p className="pass-label">Final destination</p>
                    <p className="pass-code is-wide">Anywhere.</p>
                    <p className="pass-city">The world is still waiting for you</p>
                  </div>
                </div>

                <dl className="pass-fields">
                  {FIELDS.map((f) => (
                    <div key={f.label}>
                      <dt>{f.label}</dt>
                      <dd>{f.value}</dd>
                    </div>
                  ))}
                </dl>

                <nav aria-label="Footer" className="pass-nav">
                  {COLUMNS.map((col) => (
                    <div key={col.heading}>
                      <p className="pass-label">{col.heading}</p>
                      <ul>
                        {col.links.map((l) => (
                          <li key={l.href}>
                            <Link href={l.href}>{l.label}</Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </nav>
              </div>
            </div>

            {/* The stub, past the perforation */}
            <div className="pass-stub">
              <header className="pass-band">
                <span className="pass-kind">Your copy</span>
                <span className="pass-seq">001</span>
              </header>
              <div className="pass-stub-body">
                <p className="pass-label">Flight status</p>
                <p className="pass-status">Arrived</p>
                <p className="pass-stamp" aria-hidden>
                  <span>Thank you</span>
                  <span>for flying</span>
                  <span className="pass-stamp-mark">contrail</span>
                </p>
                <div className="pass-barcode" aria-hidden>
                  <svg viewBox={`0 0 ${BARS.width} 40`} preserveAspectRatio="none">
                    {BARS.bars.map((b, i) => (
                      <rect key={i} x={b.x} y={0} width={b.w} height={40} />
                    ))}
                  </svg>
                  <span>CT 2026 · SEQ 001</span>
                </div>
              </div>
            </div>
          </article>
        </div>

        <div className="pass-foot">
          <p>A student project for Software Project I, Winter 2026.</p>
          <a href="#" className="pass-top">
            Back to the top
            <Plane className="size-3.5" />
          </a>
        </div>
      </div>
    </footer>
  );
}
