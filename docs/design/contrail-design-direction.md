<!--
Copied from the Contrail repository (private): https://github.com/aequate/swp-contrail
Source: docs/design-direction.md at commit 0580820 (18 Nov 2026), unchanged below.
File paths in this document (home/, scene/, site/, art/, tools/) are paths in that
repository; the home page components only exist here once they are migrated.
When the two differ, the Contrail repository is the newer source.
-->

# Contrail design direction

The site should feel like the concept poster
(`art/concept/` and the concept image this project started from) has come to life:
a flat, hand-inked travel poster, with a 3D plane and painted sky behind the page.
This file is the reference for every page. When you are unsure about a choice,
check it against the concept image first.

## The idea in one line

A painted anime sky with a clean italic poster on top, and one bright magenta
ribbon that ties the scroll story together.

## Palette

The tokens live in `frontend/src/app/globals.css` (`@theme`). Use them by name
(`bg-cream`, `text-navy`, `border-magenta`), not as raw hex values.

| Token | Hex | Use |
| --- | --- | --- |
| `cream` | `#F3E6D3` | Big wordmark, button faces, the footer |
| `cream-light` | `#F8EEE1` | Cards and inputs on cream |
| `magenta` | `#E2287E` | The ribbon, accents, underlines, button shadows, focus rings. Use it sparingly: one magenta thing per view |
| `magenta-deep` | `#B8155F` | Magenta pressed and hover states |
| `navy` | `#232A4D` | Headings and text on cream, ink lines. No navy surfaces on the home page for now |
| `navy-soft` | `#3A4170` | Secondary navy |
| `sky` / `sky-deep` | `#3F7DB8` / `#2F65A7` | Page background behind the canvas |
| `lavender` / `lavender-light` | `#A9A4C1` / `#CDC7DF` | Cloud shade |
| `ink` | `#1B1F36` | Body text |

The 3D ribbon is drawn flat, with no texture. Its fill is `#DE2A82`, with a
slightly deeper `#C21C6E` along its lower edge and a lighter `#EA4A95` along
its top (`scene/Ribbon.tsx`).

Cloud light is warm peach (`#FBEBDC` to `#F6C79A`), and cloud shade is lavender
(`#B9AED3` to `#C8BEDC`). The sky runs from deep blue at the top to a pale
peach haze at the horizon.

**Never** use rainbow, multi-hue or neon-glow skies, or purple-to-blue "AI"
gradients. That look was tried and rejected.

## Type

- **Display:** Poppins 600–800, *italic*, with tight tracking (`-0.035em` to
  `-0.04em`). Use it for the wordmark, headings and buttons.
  - Headings use `font-display font-extrabold italic`.
  - Small labels are upright and uppercase, with wide tracking (`0.14em`).
    The nav links (PLAN / FLY / EXPLORE) are the example.
- **Body:** Manrope, medium weight, at 75–85% navy on cream. Keep lines
  around 34–60 characters.
- The wordmark is always lower case: **contrail**.

## Components

- **Slanted button** (`.btn-slant`):
  - A cream parallelogram skewed −14°, with a 1.5 px navy border and a hard
    magenta offset shadow.
  - On hover it lifts; when pressed it closes the gap.
  - Put the label in a `<span>` so it stays upright.
  - This is the primary action. Use one per view, except the hero, which
    carries the two bookings as a pair: PLAN A FLIGHT and BOOK A ROOM, the
    second stepped back to the left along the slant.
- **Scroll cue** (`ScrollCue` in `HomeStory.tsx`): bottom left of the hero, on
  the cloud row. A small plane flies down and leaves a tapered magenta trail,
  on a loop, beside an upright SCROLL label and an italic line. Navy with a
  cream outline, like the hero lettering over a cloud. It links to the end
  of the story (`#plan`).
- **Ghost action** (`.btn-slant-ghost`): italic uppercase text over a 2 px
  underline. Use it for secondary actions.
- **Section mark** (`SectionMark`): an italic magenta number with a
  stepped rule after it. It is the poster's "01 ——". The hero has none (its
  "01" panel was removed on 2026-11-12); number the sections after it from 01.
- **Stepped rule:** a thin line that steps up once. It appears in the navbar
  and after section marks, and is drawn as an SVG with `vector-effect:
  non-scaling-stroke`.
- **Navbar** (`site/Navbar.tsx`):
  - Wordmark, stepped rule, then PLAN / FLIGHTS / HOTELS and a pill-shaped
    *Sign in*.
  - Over the hero it has no bar: cream text on a soft fade of `sky-deep`,
    so the links read when a drifting cloud passes behind them. After 80 px
    of scroll it switches to a near-solid `cream-light` bar (94%) with navy
    text and a navy hairline.
  - On phones the links move into a menu button.
- **Search panel** (`home/TripPanel.tsx`): a `.panel` with two slanted tabs
  on its top edge (the chosen one magenta). Fields sit in a hairline grid:
  small uppercase labels over display-font values. A magenta dot marks the
  field the next click on the map fills in. One full-width magenta button.
- **Name chip:** a small cream-light tag with a navy border, the airport code
  in italic and the city after it; magenta for the destination.

## Art rules

- **Ink:** every drawn thing has a dark navy ink outline. The plane gets its
  outline from the inverted hull in `Airliner.tsx`. The clouds have theirs
  painted in.
- **Clouds:** cumulus with painted, cel-shaded volumes.
  - Warm light on top, lavender shade underneath.
  - Diagonal hatching in the shade.
  - Use the sprites in `public/sprites/clouds/` rather than procedural noise
    clouds.
- **Trails:**
  - The magenta ribbon is the hero.
  - Thin tapered magenta pinstripes run beside it.
  - Thin white wind streaks fly across the sky.
  - No muddy, textured or glowing trails.
- **The plane:** a cream A320-type airliner, seen mostly from below, with
  magenta cheatlines and engine bands. The nose is one smooth, slightly
  pointed bullet with separate dark cockpit panes set low enough to show
  from below (a steep flat windscreen with a brow read as a beak).

## The home page scroll story

The page is one long scroll over a fixed 3D canvas (`home/StoryCanvas.tsx`).
The page writes its scroll position into `story` (`home/story.ts`). The
canvas eases towards that position, and the page moves its own HTML layers
with CSS variables.

| Beat | Story (`story.p`) | What happens | Where |
| --- | --- | --- | --- |
| 1. Poster | 0 | The concept image without its cream panel: open sky and clouds, the wordmark low behind the plane, GO FURTHER, PLAN A FLIGHT and BOOK A ROOM beside the nose, ribbon | `Hero` in `HomeStory.tsx`, `HeroShot.tsx`, `Poster.tsx` |
| 2. Clear | 0–0.16 | The wordmark, GO FURTHER and the buttons lift and fade | `Poster.tsx`, `--clear` |
| 3. Fly on and down | 0.02–0.44 | The plane carries on ahead, then noses down and dives out of the bottom of the frame. Its ribbon stays where it flew (it is fixed in the sky, not to the plane) | `HeroShot.tsx` (`AWAY`, `DROP`) |
| 4. Cloud cover | 0.05–0.46 | The camera tilts down onto the hero's own cloud sea. The horizon, every cloud layer and the deck below the frame (`DECK`, the bottom row carried on downwards) come up together by the same amount (`RISE`), as one picture, so scrolling only shows more of the clouds already there, until they fill the window. Nothing slides over anything else. The plane dives into them. The map is drawn under the canvas from 0.3 (`UNDER`) | `HeroShot.tsx` (`DECK`, `RISE`), `SkyClouds.tsx` (`lift`) |
| 5. The wind | 0.5–0.92 | The sky behind the deck is taken away, so the 3D canvas is see-through over the world map, and the same clouds blow apart to the left and right, the middle first, growing as they go. None stay. Only about a fifth of the nearest deck clouds carry the animated hatching, so the cover is calm. The map comes up to its size meanwhile. Once they have gone the canvas is hidden and stops drawing | `SkyClouds.tsx` (`part`), `StoryCanvas.tsx`, `WorldMap.tsx` (`DIVE_FROM`) |
| 6. Land and dock | from 0.6 | A small plane comes in over the top of the map, turns down and lands where the visitor is, large with a shadow that it comes down to meet. This runs by the clock once started. The search panel and the title plaque slide in (the panel sits below the map on narrow windows) | `WorldMap.tsx` (`LAND_AT`), `TripPanel.tsx` (`DOCK`) |

The page ends at `#plan`. The map opens zoomed in on the visitor's part of the
world: a guess from the browser's time zone (`airportForTimeZone`), which asks
no permission, and which also fills in the flight's "from".

**Never frozen.** The map and the panel answer the pointer from `LIVE` (0.7),
long before the end of the scroll, so a small leftover margin does not matter.
A scroll down of more than a few percent is carried on to the map by the
page's own eased scroll (`CARRY_FROM`, `CARRY_TIME` in `HomeStory.tsx`), and a
scroll back up from the map is carried to the poster, so the page never rests
among the clouds. Scrolling the other way, a key or a touch lets go. The
carry is off with reduced motion.

On the map, hovering names the nearest airport, a click picks it, a drag moves
it. Zooming is by the buttons, a pinch, a double click, or the wheel once the
map has been clicked (before that the wheel scrolls the page, so nobody gets
stuck). The
panel has two tabs. FLIGHT flies the plane from the departure airport to the
destination and leaves the ribbon as the route. HOTEL flies it to the city,
drops a pin there, reels the ribbon in and zooms in. The hero's two buttons
scroll here and open their own tab. What is picked is kept in `home/trip.ts`,
shared by the panel and the map.

**The map's look:** a small illustrated world, drawn on a 2D canvas.
- Land in soft greens with sandy bands at the desert latitudes, a navy ink
  coast, thin borders and a pale rim of shallows. Lakes are inked like the
  coast and the large rivers are thin blue lines. The sea is a blue gradient
  with a faint grid.
- Wind shows as faint white streaks that follow the wind right now, and the
  clouds over the map (at most 28) sit where the sky is covered right now,
  bigger where the cover is thicker. Both come from `/api/weather`
  (`src/app/api/weather/route.ts`): a coarse grid of wind and cloud cover
  over the world from Open-Meteo (free, no key), read by the server and kept
  for three hours, so visitors never call the weather service themselves. If
  it does not answer, the map uses its own model of the prevailing winds and
  the usual cloud belts. Streaks are off with reduced motion.
- Continents are named in spaced navy capitals, oceans in spaced pale italics.
  Both fade as you zoom in.
- Airports are dots in cream rings (magenta for the big hubs) with rounded
  name tags; more are named as you zoom in. Faint dotted white routes cross
  the map for life.
- The map's clouds ride the wind a little way from their place, fade and
  start again, are see-through so the map reads under them, cast a soft
  shadow, and thin out when you get close.
- The section's title, "01 Plan your next journey", is on a slanted cream
  plaque with a magenta shadow at the top left.
- Outlines come from `public/data/world-110m.json`, and `world-50m.json` once
  zoomed in (Natural Earth land, borders, lakes and rivers, built by
  `tools/map/build_world.mjs`).
- For speed the land is painted once into an offscreen picture a little larger
  than the window, and that picture is moved and scaled while the map is
  dragged or zoomed. It is repainted sharp when the view settles, drawing only
  the outlines in view, thinned to what a pixel can show. The wind streaks
  keep their tails in map units and are drawn straight onto the map, so they
  cost almost nothing and stay put while the map moves. While the clouds still
  hide the map it is not redrawn at all.

**Airport data is a placeholder** (`src/data/airports.ts`, about 100 large
airports). Replace it with the course's reference airports once the backend
serves them.

### Later changes to the story

- **Trip panel as a ticket.** The panel is a boarding pass: a stub (title,
  postmark) and a body joined by a dashed perforation with a notch punched at
  each end, a row of punched holes, boxed fields with small icons, and a
  slanted magenta search bar with three stripes at its end, on a magenta sheet.
  On wide windows it is tilted a little and straightens when used.
- **Top bar.** It never has a bar behind it. The lettering is cream over the
  hero's deep sky and navy with a cream glow once the pale clouds, then the
  map, are under it. Only the open phone menu brings a cream bar.
- **The plane's way down.** It does not point down its path: it stays side on,
  keeps level and sinks into the clouds with its nose held up and tail low,
  like an airliner on approach. It rocks a little in rough air throughout
  (off with reduced motion).
- **The map's plane is the 3D airliner** (`MapPlane.tsx`), small, on its own
  canvas over the map, seen from above and a little from the south, with a
  thicker outline. It comes in from the top right, across the top of the map
  clear of the panel, and turns down onto the "from" airport; it rolls into
  turns and holds its nose up while coming down. A flat plane stands in until
  the model has loaded.
- **Wheel on the map (2026-11-13).** A plain wheel always scrolls the page;
  it flashes "Hold Ctrl and scroll to zoom the map" over the map. Ctrl (⌘ on
  a Mac) with the wheel, or a pinch, zooms. This replaces the earlier rule
  that handed the wheel back at the zoom limits.
- **City view (2026-11-13).** Searching stays takes the page over with a lit
  2.5D map of the city and a price tag on every place; there the wheel zooms
  the city and Escape goes back. See `docs/city-map.md`.
- **Wind** is denser and a little stronger than before, still thin strokes.

- **Trails stay on the plane.** As it leaves the poster it first flies on the
  way the big ribbon runs into its tail and tips about its tail, so the thin
  trail carries the ribbon on with no corner; the fin strand gets a trail of
  its own from the fin tip. It draws away behind the cloud sea's depth before
  sinking, so the cloud tops cover it.
- **Picking airports.** A dot right under the pointer wins, then the name tag
  the pointer is on, then the nearest dot; the one already meant is sticky. A
  click goes to the airport the press began on and forgives a small wander.
  Clicking the "from" airport as the "to" swaps the ends.

- **Liquid sky (experiment).** The hero's blue is faintly marbled: slow
  drifting bands of its own tones with a thin pale line between them, and the
  pointer stirs them with a short wake. Strengths are the constants at the
  top of `Sky.tsx` (`BAND_STEP`, `BAND_LINE`, `WAKE_PUSH`); off for touch and
  with reduced motion.

- **The map has no title of its own.** "Plan your next journey" is a small
  magenta line printed along the top of the ticket, above "Where to?". Large
  lettering on the map fought the city names.
- **The "Explore" coupon.** Once a destination is picked, a dashed magenta
  coupon pops in under the search button ("Staying over? Explore Dubai",
  with a filled "Find hotels" button), so the offer is not missed.
- **X-ray on the hero plane.** Where the pointer is on the plane, a soft-edged
  patch of the skin gives way to a pale wireframe (frames along the fuselage,
  stringers across it), through which the sky shows. The patch trails the
  pointer and closes by itself a moment after the pointer stops or leaves.
  Not on touch, not with reduced motion, not on the map's plane.

- **Drawn art on the map section (2026-11-13).** The ticket's postmark is a
  stamp drawn in SVG for its size (an airliner on the Flight tab, a hotel
  front on the Hotel tab; the generated stamp pictures were too fine to read),
  the "Explore" coupon carries a drawn suitcase, and a compass rose sits by
  the zoom buttons. Sources are in `art/incoming/`, cut to
  `frontend/public/art/`. The title banners are not used: the title stays a
  small line on the ticket.

### Motion rules

- **Scroll moves things; time only breathes.** Large motion is tied to the
  scroll and eased (damping 4.5/s), so it glides between scroll steps. Idle
  motion, like the wind streaks, ribbon sway and cloud drift, is slow and
  small.
- **Respect `prefers-reduced-motion`.** Idle loops stop. The scroll story
  still works, but nothing moves on its own.
- **One shot.** The story is a single move in one scene, with no cuts. What
  happens on the map (the landing, flying a route) runs on time, and is
  skipped to its end with reduced motion.
- **Keep the frame 16:9.** The 3D frame is 16:9 and covers the window
  (`scene/framing.ts`). On portrait screens the layout stacks: GO FURTHER
  at the top and PLAN A FLIGHT at the bottom, with no panel. The wordmark is
  fitted to the width.

### Hero lettering

The wordmark and GO FURTHER are drawn inside the 3D scene (`Poster.tsx`),
between the clouds and the plane, so the plane and trails pass in front of
them. Each pixel reads the colour already drawn behind it
(`viewportSharedTexture`) and switches from cream over the blue sky to navy
over a cloud, so the letters stay readable as clouds drift through. Over a
cloud the navy letters also get a thin cream outline (13% of the font size),
so the small GO FURTHER line still separates from the cloud's shading; over
sky the outline is not drawn. The canvas stores the letters in red and the
outline in green, and the shader picks the colours. The page
keeps an sr-only `h1` and an invisible GO FURTHER that sets the size and
place of the magenta rule and the button (`TAG` in `story.ts`).

## Do and don't

**Do:**

- Flat colour fields.
- Hard offset shadows.
- Italic display type.
- One magenta accent.
- Ink outlines.
- Plenty of cream space around text.

**Don't:**

- Glassmorphism cards, apart from the solid navbar.
- Dark surfaces on the home page (for now): no navy bars, panels, footer or dark plane parts.
- Soft drop shadows.
- Rounded "SaaS" cards.
- Gradient text.
- Emoji icons.
- Stock photos.
- Centred hero text over three cards.
- Generic purple gradients.

**Other pages** (search, booking, account) use the same palette, type and
buttons on cream panels, in the shared frame (`components/site/SiteShell.tsx`):
the navbar over a band of the home page's painted sky (its liquid blue and
drifting clouds, `SkyBackdrop.tsx`) that fades into the cream, with the
section's links in the sky. Not the 3D story: only the home page carries the
canvas. The sign-in pages sit on a full-page sky above a sea of cloud banks.

## Rendering

- **Renderer:** three.js WebGPU with node materials (TSL). It falls back to
  WebGL2 by itself, and `?webgl` forces the fallback for testing.
- **Plane model:** `public/models/contrail-airliner.glb`, built by
  `tools/airliner/build_contrail_airliner.py` (see `docs/airliner.md`).
- **Sprites:** under `public/sprites/`. `docs/image-prompts.md` lists the
  sprites still needed.
