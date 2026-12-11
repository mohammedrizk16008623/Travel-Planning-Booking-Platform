"use client";

import { useState } from "react";
import { airportByCode } from "@/data/airports";
import DriftClouds from "./DriftClouds";
import { getTrip, setTrip } from "./trip";
import "./TripShowcase.css";

type CityStop = {
  code: string;
  name: string;
  country: string;
  days: string;
  stayImg: string;
  stayAlt: string;
  streetImg: string;
  streetAlt: string;
  schedule: [string, string][];
};

const CITIES: CityStop[] = [
  {
    code: "HND",
    name: "TOKYO",
    country: "Japan",
    days: "5 Days",
    stayImg: "/art/home/ribbon-tokyo-stay.webp",
    stayAlt: "Sunlit Tokyo hotel balcony overlooking Tokyo Tower and cherry blossoms",
    streetImg: "/art/home/ribbon-tokyo-street.webp",
    streetAlt: "Lantern-lit Tokyo alley at twilight with Skytree in the distance",
    schedule: [
      ["08:40", "ARRIVE · HND"],
      ["15:00", "CHECK IN · SHINJUKU"],
      ["18:30", "EXPLORE · ASAKUSA"],
    ],
  },
  {
    code: "CAI",
    name: "CAIRO",
    country: "Egypt",
    days: "3 Days",
    stayImg: "/art/home/ribbon-cairo-stay.webp",
    stayAlt: "Sunlit Cairo balcony with mint tea overlooking the Nile and Giza pyramids",
    streetImg: "/art/home/ribbon-cairo-street.webp",
    streetAlt: "Lantern-lit stone arches of Khan el-Khalili at dusk",
    schedule: [
      ["09:15", "ARRIVE · CAI"],
      ["14:00", "CHECK IN · ZAMALEK"],
      ["19:00", "EXPLORE · KHAN EL-KHALILI"],
    ],
  },
  {
    code: "FCO",
    name: "ROME",
    country: "Italy",
    days: "4 Days",
    stayImg: "/art/home/ribbon-rome-stay.webp",
    stayAlt: "Sunlit Roman terrace with lemon trees and espresso overlooking St. Peter's dome",
    streetImg: "/art/home/ribbon-rome-street.webp",
    streetAlt: "String-lit Trastevere cobblestone alley draped in magenta bougainvillea",
    schedule: [
      ["10:20", "ARRIVE · FCO"],
      ["15:00", "CHECK IN · TRASTEVERE"],
      ["19:30", "EXPLORE · CENTRO"],
    ],
  },
];

// Each poster picture also comes at a smaller mobile size (-sm) and twice the size (-2x)
const small = (src: string) => src.replace(/\.webp$/, "-sm.webp");
const twice = (src: string) => src.replace(/\.webp$/, "-2x.webp");

export default function TripShowcase() {
  const [index, setIndex] = useState(0);
  const city = CITIES[index];

  const planThis = () => {
    const dest = airportByCode(city.code);
    if (!dest) return;
    const { from } = getTrip();
    setTrip(dest === from ? { tab: "hotel", stay: dest } : { tab: "flight", to: dest, field: "to" });
  };

  return (
    <section
      id="trips"
      tabIndex={-1}
      aria-labelledby="trips-title"
      className="relative isolate overflow-clip text-navy outline-none"
    >
      {/* Up in the open sky, around the heading, as in the hero */}
      <DriftClouds lanes={[{ layer: "far", top: "max(6.5rem, 19dvh)", delay: 120 }, { layer: "mid", top: "max(8rem, 24dvh)", delay: 40 }]} />
      {/* Leave space above the controls for the cloud canopy from HomeStory. */}
      <div className="routes-poster-width relative z-10 flex flex-wrap items-center justify-end gap-x-6 gap-y-3 px-5 pt-[max(7rem,22dvh)] pb-3 sm:px-10">
        {/* Named for screen readers only; the city tabs speak for themselves */}
        <h2 id="trips-title" className="sr-only">
          Featured routes
        </h2>

        <div role="tablist" aria-label="Featured destinations" className="flex flex-wrap items-center gap-2 max-[360px]:gap-1">
          {CITIES.map((c, i) => {
            const active = i === index;
            return (
              <button
                key={c.code}
                id={`featured-${c.code}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls="featured-poster"
                onClick={() => setIndex(i)}
                className={`-skew-x-[14deg] cursor-pointer border-[1.5px] border-navy px-3 py-2 font-display text-xs font-extrabold uppercase italic tracking-[0.06em] transition-[background-color,box-shadow] max-[360px]:px-1.5 sm:px-4 ${
                  active
                    ? "bg-magenta-deep text-cream-light shadow-[3px_3px_0_var(--color-navy)]"
                    : "bg-cream-light text-navy hover:bg-cream hover:shadow-[3px_3px_0_var(--color-magenta)]"
                }`}
              >
                <span className="inline-flex skew-x-[14deg] items-baseline gap-1.5">
                  <span>{c.name}</span>
                  <span className={`font-mono text-[0.65rem] font-normal not-italic ${active ? "text-cream-light/85" : "text-navy-soft"}`}>
                    {c.code}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div
        id="featured-poster"
        role="tabpanel"
        aria-labelledby={`featured-${city.code}`}
        className="routes-poster-width relative pb-14 [container-type:inline-size] md:pb-20"
      >
        <div className="routes-collage">
          <svg
            aria-hidden
            viewBox="0 0 1600 900"
            preserveAspectRatio="none"
            className="routes-wordmark"
          >
            <text
              key={city.code}
              x="783"
              y="346"
              textAnchor="middle"
              textLength="1608"
              lengthAdjust="spacingAndGlyphs"
              fontSize="460"
              className="fill-white font-display font-extrabold italic tracking-[-0.045em] transition-opacity duration-300 starting:opacity-0"
            >
              {city.name}
            </text>
          </svg>

          {/* The entry and exit extend past the poster so the trail runs to the edges of the section. */}
          <svg
            aria-hidden
            viewBox="0 0 1600 900"
            preserveAspectRatio="none"
            className="routes-ribbon-back"
          >
            <path
              d="M -1600 242 C -590 242 -180 176 -30 160 C 131 128 325 243 562 353 L 554 380 C 319 272 130 161 -30 193 C -182 208 -593 273 -1600 273 Z"
              className="fill-magenta"
            />
            <path
              d="M 1084 341 C 1309 282 1476 223 1634 201 C 1858 161 2430 179 3200 179 L 3200 219 C 2427 219 1859 202 1634 240 C 1472 261 1308 316 1092 373 Z"
              className="fill-magenta"
            />
          </svg>

          <div className="routes-frame routes-stay">
            <div className="routes-window">
              {/* eslint-disable-next-line @next/next/no-img-element -- local optimized poster art */}
              <img
                key={city.stayImg}
                src={city.stayImg}
                srcSet={`${small(city.stayImg)} 640w, ${city.stayImg} 1280w, ${twice(city.stayImg)} 2048w`}
                sizes="(width < 48rem) 100vw, min(55vw, 98svh)"
                alt={city.stayAlt}
                width={1280}
                height={960}
                loading="lazy"
                decoding="async"
              />
            </div>
          </div>
          <div className="routes-frame routes-wing">
            <div className="routes-window">
              {/* eslint-disable-next-line @next/next/no-img-element -- local optimized poster art */}
              <img
                src="/art/home/ribbon-wing.webp"
                srcSet="/art/home/ribbon-wing-sm.webp 640w, /art/home/ribbon-wing.webp 1280w, /art/home/ribbon-wing-2x.webp 2048w"
                sizes="(width < 48rem) 50vw, min(39vw, 70svh)"
                alt="Contrail airliner wing with magenta winglet above sunlit clouds"
                width={1280}
                height={960}
                loading="lazy"
                decoding="async"
              />
            </div>
          </div>
          <div className="routes-frame routes-street">
            <div className="routes-window">
              {/* eslint-disable-next-line @next/next/no-img-element -- local optimized poster art */}
              <img
                key={city.streetImg}
                src={city.streetImg}
                srcSet={`${small(city.streetImg)} 540w, ${city.streetImg} 900w, ${twice(city.streetImg)} 1500w`}
                sizes="(width < 48rem) 50vw, min(29vw, 52svh)"
                alt={city.streetAlt}
                width={900}
                height={1200}
                loading="lazy"
                decoding="async"
              />
            </div>
          </div>

          {/* The same loop tucks under the balcony and street, then crosses the balcony's foreground. */}
          <svg
            aria-hidden
            viewBox="0 0 1600 900"
            preserveAspectRatio="none"
            className="routes-ribbon-return"
          >
            <defs>
              <linearGradient id="featured-ribbon-fold">
                <stop offset="0" stopColor="var(--color-magenta-deep)" />
                <stop offset=".32" stopColor="var(--color-magenta)" />
              </linearGradient>
              <g id="featured-ribbon-loop">
                <path
                  d="M 450 550 C 247 573 144 666 293 742 C 489 842 968 847 1273 699 C 1328 672 1357 646 1383 616 C 1321 666 1244 695 1172 713 C 895 785 519 781 347 711 C 248 671 272 613 444 581 Z"
                  className="hidden fill-magenta md:block"
                />
                <path
                  d="M 450 550 C 299 567 204 622 232 680 C 249 701 292 714 347 711 C 248 671 272 613 444 581 Z"
                  className="hidden fill-magenta-deep md:block"
                />
                <path
                  d="M 132 544 C 34 590 -26 655 134 733 C 356 840 975 835 1273 699 C 1328 672 1357 646 1383 616 C 1321 666 1244 695 1172 713 C 904 788 386 779 172 708 C 58 667 71 610 128 572 Z"
                  fill="url(#featured-ribbon-fold)"
                  className="md:hidden"
                />
              </g>
            </defs>
            <use href="#featured-ribbon-loop" />
          </svg>
          <svg aria-hidden viewBox="0 0 1600 900" preserveAspectRatio="none" className="routes-ribbon-front">
            <use href="#featured-ribbon-loop" />
          </svg>
        </div>

        <div className="routes-footer">
          <dl
            key={city.code}
            className="space-y-1 font-mono text-xs uppercase tracking-[0.09em] text-white transition-opacity duration-300 starting:opacity-0 lg:text-sm"
          >
            {city.schedule.map(([time, label]) => (
              <div key={time} className="flex gap-3">
                <dt className="tabular-nums text-white/75">{time}</dt>
                <dd>{label}</dd>
              </div>
            ))}
          </dl>
          <a href="#plan" onClick={planThis} className="btn-slant whitespace-nowrap text-sm lg:text-base">
            <span>
              Plan your trip <Arrow />
            </span>
          </a>
        </div>
      </div>
    </section>
  );
}

function Arrow() {
  return (
    <svg aria-hidden viewBox="0 0 20 12" className="h-[0.8em] w-[1.35em]" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M0 6h17M12 1l5 5-5 5" />
    </svg>
  );
}
