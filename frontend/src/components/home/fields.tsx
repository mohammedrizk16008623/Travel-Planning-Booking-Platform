"use client";

// The site's own dropdown and date fields, in place of the browser's: a
// button that shows the value, and a small card under it (above, when there
// is no room) with the choices or a month to pick a day from. Both carry a
// form field of the same name, so a plain form still sends them.
//
// The card is put on the page's body, clear of the ticket, which is cut to
// its shape and lies askew (globals.css) and would clip it.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

const CARD = "fixed z-[60] rounded-[0.7rem] border-[1.5px] border-navy bg-cream-light font-display text-navy shadow-[4px_4px_0_var(--color-magenta)]";
// Room kept between the card and the window's edge (px)
const EDGE = 8;

// ---- The card under a field ----

type CardControl = {
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  relatedViewId?: string;
};

function useCard(height: number, minWidth: number, { expanded, onExpandedChange, relatedViewId }: CardControl = {}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const at = expanded === false ? null : position;

  const open = () => {
    const r = anchor.current?.closest("label")?.getBoundingClientRect() ?? anchor.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.max(minWidth, r.width);
    const left = Math.max(EDGE, Math.min(r.left, window.innerWidth - width - EDGE));
    const below = window.innerHeight - r.bottom - EDGE;
    // Under the field if it fits or there is more room there than above
    setPosition(below >= height || below >= r.top ? { left, width, top: r.bottom + 4, maxHeight: Math.max(120, below - 4) } : { left, width, bottom: window.innerHeight - r.top + 4, maxHeight: r.top - EDGE - 4 });
    onExpandedChange?.(true);
  };
  const close = useCallback((refocus = false) => {
    setPosition(null);
    onExpandedChange?.(false);
    if (refocus) anchor.current?.focus({ preventScroll: true });
  }, [onExpandedChange]);

  // A press anywhere else, or the page moving under it, puts it away
  useEffect(() => {
    if (!at) return;
    const away = (e: Event) => {
      const t = e.target as Node | null;
      const related = relatedViewId ? document.getElementById(relatedViewId) : null;
      if (t && (card.current?.contains(t) || anchor.current?.contains(t) || related?.contains(t))) return;
      close();
    };
    const gone = () => close();
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("wheel", away, { capture: true, passive: true });
    window.addEventListener("resize", gone);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("wheel", away, true);
      window.removeEventListener("resize", gone);
    };
  }, [at, close, relatedViewId]);

  // Escape dismisses the current field and restores focus to its trigger.
  const keys = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !at) return;
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();
    close(true);
  };
  return { anchor, card, at, open, close, keys };
}

// The form field behind a custom one: unseen, but it is sent with the form and
// the browser can still say "fill this in" at it
function Sent({ name, value, required }: { name?: string; value: string; required?: boolean }) {
  if (!name) return null;
  return <input tabIndex={-1} aria-hidden name={name} value={value} required={required} onChange={() => {}} className="pointer-events-none absolute bottom-0 left-4 h-px w-px opacity-0" />;
}

function Chevron({ up }: { up: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 12 8" className={`h-[0.4em] w-[0.6em] shrink-0 text-magenta transition-transform ${up ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 1.5 6 6.5l5-5" />
    </svg>
  );
}

// ---- A dropdown ----

export function Choice<T extends string | number>({
  options,
  value,
  defaultValue,
  onChange,
  expanded,
  onExpandedChange,
  relatedViewId,
  name,
  label,
  className = "",
}: {
  /** Each choice: its value and what it reads as */
  options: readonly (readonly [T, string])[];
  value?: T;
  defaultValue?: T;
  onChange?: (v: T) => void;
  name?: string;
  /** What the field is, for screen readers */
  label: string;
  className?: string;
} & CardControl) {
  const [own, setOwn] = useState(defaultValue ?? options[0][0]);
  const now = value ?? own;
  const { anchor, card, at, open, close, keys } = useCard(Math.min(options.length, 7) * 34 + 10, 150, { expanded, onExpandedChange, relatedViewId });
  const pick = (v: T) => {
    setOwn(v);
    onChange?.(v);
    close(true);
  };
  // The arrows walk the list
  const walk = (e: KeyboardEvent) => {
    keys(e);
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [...(card.current?.querySelectorAll("button") ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    all[Math.max(0, Math.min(all.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
  };
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={!!at}
        aria-label={label}
        onClick={() => (at ? close() : open())}
        onKeyDown={(e) => {
          keys(e);
          if (!at && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            open();
          }
        }}
        className={`flex w-full min-w-0 items-center justify-between gap-1.5 text-left outline-none ${className}`}
      >
        <span className="truncate">{options.find(([v]) => v === now)?.[1]}</span>
        <Chevron up={!!at} />
      </button>
      <Sent name={name} value={String(now)} />
      {at &&
        createPortal(
          <div ref={card} role="listbox" aria-label={label} style={at} onKeyDown={walk} className={`${CARD} ticket-scroll overflow-y-auto p-1`}>
            {options.map(([v, text]) => (
              <button
                key={v}
                type="button"
                role="option"
                aria-selected={v === now}
                // The one chosen has the focus when the list opens
                  ref={v === now ? (el) => el?.focus({ preventScroll: true }) : undefined}
                onClick={() => pick(v)}
                className={`flex w-full items-center justify-between gap-3 rounded-[0.45rem] px-2.5 py-1.5 text-left text-[0.85rem] font-bold outline-none transition-colors ${
                  v === now ? "bg-navy text-cream" : "hover:bg-magenta/12 focus-visible:bg-magenta/12"
                }`}
              >
                {text}
                {v === now && <i className="size-1.5 shrink-0 rounded-full bg-magenta" />}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

// ---- A date ----

const DAYS = ["M", "T", "W", "T", "F", "S", "S"];
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const today = () => {
  const d = new Date();
  return iso(d.getFullYear(), d.getMonth(), d.getDate());
};
const reads = (v: string) => new Date(`${v}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function DateField({
  value,
  defaultValue = "",
  onChange,
  name,
  min,
  required,
  label,
  placeholder = "Add date",
  className = "",
}: {
  /** The day as YYYY-MM-DD, or "" for none */
  value?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
  name?: string;
  /** The first day that can be picked (YYYY-MM-DD); today if not given */
  min?: string;
  required?: boolean;
  label: string;
  placeholder?: string;
  className?: string;
}) {
  const [own, setOwn] = useState(defaultValue);
  const now = value ?? own;
  const { anchor, card, at, open, close, keys } = useCard(310, 264);
  // The month on show: [year, month from 0]
  const [month, setMonth] = useState<[number, number]>([2026, 0]);
  // Today and the first day that can be picked, read when the card opens (not while the page is being built)
  const [days, setDays] = useState({ today: "", first: "" });
  const { first } = days;

  const show = () => {
    const day = today();
    const first = min && min > day ? min : day;
    setDays({ today: day, first });
    const from = now || first;
    setMonth([+from.slice(0, 4), +from.slice(5, 7) - 1]);
    open();
  };
  const pick = (v: string) => {
    setOwn(v);
    onChange?.(v);
    close(true);
  };
  const turn = (by: number) => setMonth(([y, m]) => [y + Math.floor((m + by) / 12), (((m + by) % 12) + 12) % 12]);

  const [y, m] = month;
  // Blank cells before the 1st, the week starting on Monday
  const lead = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const back = iso(y, m, 1) > first;
  const arrow = "grid size-7 place-items-center rounded-full border-[1.5px] border-navy/30 text-navy outline-none transition-colors hover:border-magenta hover:bg-magenta hover:text-cream focus-visible:border-magenta disabled:pointer-events-none disabled:opacity-25";

  let cells: ReactNode[] = [];
  if (at) {
    const day = days.today;
    cells = [
      ...Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />),
      ...Array.from({ length: count }, (_, i) => {
        const v = iso(y, m, i + 1);
        const on = v === now;
        return (
          <button
            key={v}
            type="button"
            disabled={v < first}
            aria-pressed={on}
            aria-label={reads(v)}
            onClick={() => pick(v)}
            className={`grid aspect-square place-items-center rounded-full text-[0.8rem] font-bold outline-none transition-colors disabled:pointer-events-none disabled:font-medium disabled:text-navy/25 ${
              on ? "bg-magenta text-cream" : `hover:bg-navy hover:text-cream focus-visible:bg-navy focus-visible:text-cream ${v === day ? "ring-[1.5px] ring-inset ring-magenta" : ""}`
            }`}
          >
            {i + 1}
          </button>
        );
      }),
    ];
  }

  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={!!at}
        aria-label={`${label}${now ? `: ${reads(now)}` : ""}`}
        onClick={() => (at ? close() : show())}
        onKeyDown={keys}
        className={`flex w-full min-w-0 items-center justify-between gap-1.5 text-left outline-none ${className}`}
      >
        <span className={`truncate ${now ? "" : "text-navy/35"}`}>{now ? reads(now) : placeholder}</span>
        <Chevron up={!!at} />
      </button>
      <Sent name={name} value={now} required={required} />
      {at &&
        createPortal(
          <div ref={card} role="dialog" aria-label={label} style={{ ...at, maxHeight: undefined }} onKeyDown={keys} className={`${CARD} p-3`}>
            <div className="flex items-center justify-between">
              <button type="button" aria-label="The month before" disabled={!back} onClick={() => turn(-1)} className={arrow}>
                <svg aria-hidden viewBox="0 0 8 12" className="h-2.5 w-2" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6.5 1 1.5 6l5 5" />
                </svg>
              </button>
              <b className="text-[0.95rem] font-extrabold italic tracking-[-0.02em]">{new Date(Date.UTC(y, m, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</b>
              <button type="button" aria-label="The month after" onClick={() => turn(1)} className={arrow}>
                <svg aria-hidden viewBox="0 0 8 12" className="h-2.5 w-2" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M1.5 1l5 5-5 5" />
                </svg>
              </button>
            </div>
            <div className="mt-2 grid grid-cols-7 gap-0.5 text-center">
              {DAYS.map((d, i) => (
                <span key={i} className="pb-1 text-[0.6rem] font-bold uppercase tracking-[0.12em] text-navy/45">
                  {d}
                </span>
              ))}
              {cells}
            </div>
            {now && !required && (
              <button type="button" onClick={() => pick("")} className="mt-2 block w-full border-t-[1.5px] border-dashed border-navy/20 pt-2 text-center text-[0.66rem] font-extrabold uppercase italic tracking-[0.12em] text-navy/55 outline-none hover:text-magenta focus-visible:text-magenta">
                Clear date
              </button>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

// ---- Who is travelling ----

/** How many of each kind of traveller, by row key */
export type Party = Record<string, number>;
export type PartyRow = {
  /** Also the name the count is sent under */
  key: string;
  label: string;
  /** Ages, under the label */
  hint?: string;
  /** Singular and plural, for the summary on the field */
  one: string;
  many: string;
  min: number;
  /** The most there can be, given the rest of the party */
  max: (party: Party) => number;
};

const STEP =
  "grid size-7 place-items-center rounded-full border-[1.5px] border-navy/30 text-navy outline-none transition-colors hover:border-magenta hover:bg-magenta hover:text-cream focus-visible:border-magenta disabled:pointer-events-none disabled:opacity-25";

// Each count held between its row's least and most, in row order, so a later
// row (infants) follows an earlier one (adults) when that one goes down
function fit(rows: readonly PartyRow[], party: Party) {
  const out = { ...party };
  for (const r of rows) out[r.key] = Math.max(r.min, Math.min(r.max(out), out[r.key] ?? r.min));
  return out;
}

export function PartyField({
  rows,
  defaultValue,
  totalName,
  unit,
  note,
  label,
  className = "",
}: {
  rows: readonly PartyRow[];
  /** What the whole party is counted as when it mixes kinds: [one, many] */
  unit: readonly [string, string];
  defaultValue: Party;
  /** Also send the whole party's size under this name */
  totalName?: string;
  /** A line under the rows (a rule worth knowing) */
  note?: string;
  label: string;
  className?: string;
}) {
  const [party, setParty] = useState(() => fit(rows, defaultValue));
  const { anchor, card, at, open, close, keys } = useCard(rows.length * 58 + (note ? 96 : 64), 264);
  const change = (key: string, by: number) => setParty((p) => fit(rows, { ...p, [key]: (p[key] ?? 0) + by }));
  const counted = rows.filter((r) => party[r.key] > 0);
  const total = rows.reduce((n, r) => n + party[r.key], 0);
  const each = counted.map((r) => `${party[r.key]} ${party[r.key] === 1 ? r.one : r.many}`).join(", ");
  // One kind reads as it is ("2 adults"); a mix reads as a total ("3 guests"), the breakdown is in the card
  const summary = counted.length === 1 ? each : `${total} ${total === 1 ? unit[0] : unit[1]}`;

  // The card opens with the focus on its first button
  useEffect(() => {
    if (at) card.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [at, card]);

  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={!!at}
        aria-label={`${label}: ${each}`}
        onClick={() => (at ? close() : open())}
        onKeyDown={keys}
        className={`flex w-full min-w-0 items-center justify-between gap-1.5 text-left outline-none ${className}`}
      >
        <span className="truncate">{summary}</span>
        <Chevron up={!!at} />
      </button>
      {rows.map((r) => (
        <Sent key={r.key} name={r.key} value={String(party[r.key])} />
      ))}
      <Sent name={totalName} value={String(total)} />
      {at &&
        createPortal(
          <div ref={card} role="dialog" aria-label={label} style={{ ...at, maxHeight: undefined }} onKeyDown={keys} className={`${CARD} px-3.5 pb-3 pt-1.5`}>
            {rows.map((r) => {
              const n = party[r.key];
              return (
                <div key={r.key} className="flex items-center justify-between gap-4 border-b-[1.5px] border-dashed border-navy/15 py-2.5">
                  <span className="min-w-0">
                    <b className="block text-[0.9rem] font-extrabold leading-tight">{r.label}</b>
                    {r.hint && <span className="block text-[0.68rem] font-semibold text-navy/55">{r.hint}</span>}
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <button type="button" aria-label={`One fewer ${r.one}`} disabled={n <= r.min} onClick={() => change(r.key, -1)} className={STEP}>
                      <svg aria-hidden viewBox="0 0 12 12" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                        <path d="M2 6h8" />
                      </svg>
                    </button>
                    <output aria-live="polite" aria-label={`${r.label}: ${n}`} className="w-5 text-center text-[0.95rem] font-extrabold tabular-nums">
                      {n}
                    </output>
                    <button type="button" aria-label={`One more ${r.one}`} disabled={n >= r.max(party)} onClick={() => change(r.key, 1)} className={STEP}>
                      <svg aria-hidden viewBox="0 0 12 12" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                        <path d="M2 6h8M6 2v8" />
                      </svg>
                    </button>
                  </span>
                </div>
              );
            })}
            {note && <p className="pt-2.5 text-[0.68rem] font-semibold leading-snug text-navy/60">{note}</p>}
            <button
              type="button"
              onClick={() => close(true)}
              className="mt-2.5 block w-full -skew-x-[14deg] bg-navy py-1.5 text-center text-[0.75rem] font-extrabold uppercase italic tracking-[0.12em] text-cream outline-none transition-colors hover:bg-magenta focus-visible:bg-magenta"
            >
              <span className="inline-block skew-x-[14deg]">Done</span>
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
