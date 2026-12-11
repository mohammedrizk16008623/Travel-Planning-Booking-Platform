import type { RouteEnd } from "../components/RouteHeader";

// The arc between the two ends, in the SVG's own units, drawn left to right
// and right to left
const ARC = "M8 52 C 92 -4, 208 -4, 292 52";
const BACK = "M292 52 C 208 -4, 92 -4, 8 52";
const PLANE =
  "M21 12c0-.8-.7-1.3-1.5-1.3H15L10 3H8l2.5 7.7H6L4.3 8.5H3l1 3.5-1 3.5h1.3L6 13.3h4.5L8 21h2l5-7.7h4.5c.8 0 1.5-.5 1.5-1.3z";

/**
 * FLT-22: the route over the 3D plane, as a navigation chart: the two
 * airports at either end of a dashed course, and a little plane that flies it
 * as the page opens, drawing a thin magenta line behind it, then stays at the
 * destination. The ends keep their places on the chart, so the return flight
 * flies the other way, right to left. Its flight number and time sit under
 * the arc.
 */
export function RouteChart({
  from,
  to,
  caption,
  back = false,
}: {
  from: RouteEnd;
  to: RouteEnd;
  caption: string;
  back?: boolean;
}) {
  const [left, right] = back ? [to, from] : [from, to];
  const path = back ? BACK : ARC;
  return (
    <div className="route-chart grid grid-cols-[auto_minmax(0,1fr)_auto] items-end gap-3 sm:gap-6">
      <End end={left} from={!back} />
      <div className="relative mb-5 sm:mb-7">
        {/* Keyed by the way it flies, so it draws again when that changes */}
        <svg
          key={back ? "back" : "out"}
          viewBox="0 0 300 60"
          className="h-auto w-full overflow-visible"
          aria-hidden
        >
          <path d={path} className="route-chart-course" pathLength={1} />
          <path d={path} className="route-chart-flown" pathLength={1} />
          <circle cx="8" cy="52" r="4.5" className="route-chart-end" data-to={back ? "" : undefined} />
          <circle cx="292" cy="52" r="4.5" className="route-chart-end" data-to={back ? undefined : ""} />
          <g className="route-chart-plane">
            <path transform="translate(-12 -12)" d={PLANE} />
            <animateMotion
              dur="2.2s"
              fill="freeze"
              rotate="auto"
              calcMode="spline"
              keyPoints="0;0;1"
              keyTimes="0;0.12;1"
              keySplines="0 0 1 1;0.55 0 0.25 1"
              path={path}
            />
          </g>
        </svg>
        <p className="route-chart-caption">{caption}</p>
      </div>
      <End end={right} right from={back} />
    </div>
  );
}

function End({
  end,
  right = false,
  from,
}: {
  end: RouteEnd;
  right?: boolean;
  from: boolean;
}) {
  return (
    <div className={right ? "text-right" : ""}>
      <p className="route-chart-small">
        <span className="sr-only">{from ? "From " : "To "}</span>
        {end.place}
      </p>
      <p className="route-chart-code">{end.code}</p>
      {end.when && <p className="route-chart-when">{end.when}</p>}
    </div>
  );
}
