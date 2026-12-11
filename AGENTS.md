# Instructions for coding agents

This file is for every AI coding agent working in this repository (Claude Code,
Codex, Cursor, Copilot and others). Read all of it before changing anything.
`CLAUDE.md` points here. `frontend/AGENTS.md` adds a Next.js rule and is
rewritten by `next dev`, so do not put team rules in it.

## The project

GIU Software Project I, Winter 2026: a travel planning and booking platform.
One NestJS backend (`backend/`), one Next.js frontend (`frontend/`), one
MongoDB Atlas database. A team of eight students.

- What to build: the official requirements workbook. Each requirement has an
  ID (ACC-01, FLT-11, HTL-16, PAY-01, ITN-21, BLG-01, GEN-07 and so on).
  [docs/requirements/coverage.md](docs/requirements/coverage.md) lists every
  ID with its endpoints and status.
- The API: Swagger at <http://localhost:3000/api/docs> while the backend runs.
  Search it for a requirement ID to find its endpoints.
- Milestone 2 (frontend and integration) is due **11 December 2026**. Mandatory
  requirements come before optional (bonus) ones.

## Before you start

1. **Ask the user which requirement IDs they are working on** (for example
   `ITN-01` to `ITN-28`, `BON-02`) unless they already said. The team's split
   is in its group chat, not in this repository, so do not guess it from
   folder names or git history.
2. **List every route of those IDs** from Swagger (search for each ID) or
   [docs/requirements/coverage.md](docs/requirements/coverage.md), optional
   (bonus) ones included.
3. **Before calling the work done, check each route on that list is used by a
   page**, and tell the user which ones are not. A route with no screen is an
   unfinished requirement, however good the rest looks.

## Rules that are never broken

1. **Branches.** Branch from `develop` as `feature/<ID>-short-name` or
   `fix/<ID>-short-name`. Open the pull request into `develop`. Never push to or
   open a PR into `main`. Never merge a PR into another feature branch: a
   stacked PR merged that way never reaches `develop`.
2. **Requirement IDs** go in every commit message, PR title and Swagger summary,
   for example `feat(hotels): cancel a reservation (HTL-21)`.
3. **Stay within the task.** Change only what you were asked to work on. Who
   works on what is agreed in the team's group chat, not in this file, and
   people have worked on each other's areas, so never assume a folder or a
   feature belongs to anyone. If a shared file must change (see "Shared
   files"), keep the change minimal and say so in the PR description.
4. **Log AI use.** The course requires it. Append an entry to
   [AI_PROMPTS.txt](AI_PROMPTS.txt) in the existing format (date, student, tool,
   requirement IDs, prompt, how the output was used) in the same PR.
5. **No secrets in git.** `backend/.env` is ignored. Never commit keys,
   connection strings or test card data. Never read other projects' `.env` files.
6. **Do not commit lockfile churn.** If `npm install` changes a
   `package-lock.json` that you did not mean to change, restore it. Lockfile
   fixes go in their own PR.
7. **Backend validation stays authoritative.** Frontend checks are for comfort
   only and never replace a backend check or authorization.
8. **Ask before** deleting files, rewriting history, force-pushing, or changing
   code outside the task you were given.

## Running it

- Node.js 22 or newer.
- Backend: `cd backend && npm install && npm run start:dev` (port 3000). Needs
  `backend/.env` (see `.env.example` and the README).
- Frontend: `cd frontend && npm install && npm run dev -- -p 3001`. Browser
  calls to `/api/*` are forwarded to the backend by `next.config.ts`, so the
  backend's httpOnly cookies work without CORS.
- **MongoDB must be a replica set.** The backend uses transactions. Atlas is
  one already; a plain local `mongod` fails with "Transaction numbers are only
  allowed on a replica set member". For a local database, start a one-node
  replica set.
- `develop`'s `backend/package-lock.json` is out of sync with `package.json`,
  so `npm ci` fails there until someone fixes it; use `npm install`.

## Checks before a PR

- Frontend: `npm run lint`, `npm run build`, `npm test`.
- Backend: `npm test` (in-memory MongoDB, no `.env` needed), at least the
  specs of the modules you touched, and `npm run build`.
- **Run your feature against the real backend in a browser** before opening
  the PR. Response shapes that were only guessed are the most common bug.
- Every route of the requirement IDs you worked on is used by a page.
- Update the requirement's row in `docs/requirements/coverage.md`.

## Backend conventions

- One NestJS module per feature (auth, users, admin, flights, flight-bookings,
  hotels, hotel-bookings, payments, booking-policies, itineraries, blog,
  notifications). Controllers stay thin; services hold the rules.
- Every input goes through a DTO with class-validator. The global
  `ValidationPipe` uses `whitelist` and `forbidNonWhitelisted`.
- Modules talk through exported services or ports (see
  `itineraries/flight-search.port.ts`). Never read another module's collection
  directly when it exports a service for it.
- Pages of results: 10 per page with `page`. Errors use Nest's HTTP exceptions
  with a readable message, because the frontend shows it as is.
- Some modules have their own rules, enforced by their specs (for example
  `itineraries` forbids `@IsOptional()` and uses `OptionalButNotNull`). Run the
  module's specs before committing.

## Frontend conventions

This is Next.js 16 with React 19, Tailwind CSS 4 and `cacheComponents: true`.
It differs from older Next.js: read `frontend/node_modules/next/dist/docs/`
for anything you are unsure of.

- **Routes** in `frontend/src/app/<route>/page.tsx` stay thin. **Feature code**
  lives in `frontend/src/features/<feature>/` (components, types, client calls).
- **Shared layer**, `frontend/src/features/platform/`:
  - `api(path, { method, body })` for client components. It refreshes an
    expired session once, then sends the user to log in.
  - `serverApi(path)` and `requireUser(returnPath, roles)` for server
    components. Pages protect themselves with `requireUser`; there is no
    `proxy.ts`.
  - `errorMessage(error)` turns any error into text for the user.
- **Data access must sit inside `<Suspense>`** (cookies, `searchParams`,
  `serverApi`), or the build fails under `cacheComponents`. Copy the pattern
  of an existing page: the page renders `<Suspense fallback>` around an async
  component that does the work.
- Never pass a function from a server component to a client component (props
  must be serializable). Pass data and work it out on the client.
- After a change made from a client component, call `router.refresh()` so
  derived values (numbering, dates, totals) come back from the backend instead
  of being recomputed in the browser.
- Tokens stay in the backend's httpOnly cookies. Never put tokens or user data
  in `localStorage` or `sessionStorage`.
- Do not add a Next route handler under `src/app/api/`: it would shadow the
  backend route of the same path.
- Every page needs loading, error and empty states. Every destructive action
  asks for confirmation first (GEN-03). Use the shared `ConfirmDialog` of your
  feature's look.
- Pages must fit a 390 px wide phone.

## Design: the Contrail look

The whole site follows the Contrail design: a flat, hand-inked travel poster.
Cream paper, navy ink, one magenta accent, the daytime sky.

**The page frame** is shared: `frontend/src/components/site/SiteShell.tsx`.
Give your section a `layout.tsx` that wraps its pages in `<SiteShell>`, with
your section's links in a `<SectionMenu>` (see `app/hotels/layout.tsx` or
`features/itineraries/components/Frame.tsx`). It draws the site's navbar
(`components/site/Navbar.tsx`) over a band of the home page's sky
(`components/site/SkyBackdrop.tsx`) that fades into the cream paper, with the
section links up in the sky. The default short band ends above the page
title, so a page written for cream needs nothing else. `band="tall"` runs the
sky behind the title too; the blog uses it and sets its titles in cream with
a hard navy shadow. Do not draw your own header or navbar. The sign-in pages
are the one exception: they sit on a full-page sky (`SkyBackdrop
variant="full"`, `features/auth/AuthPage.tsx`).

**Inside the page,** follow `frontend/src/features/itineraries/` (`ui.ts` for
the class strings, `components/Frame.tsx` for section marks,
`components/ConfirmDialog.tsx`). Build new pages the same way: a `ui.ts` in
your feature with Contrail values, rather than inventing new styles.

**Tokens** are in `frontend/src/app/globals.css`. Use them by name
(`bg-cream`, `text-navy`, `border-magenta`), never as raw hex values:

| Token | Use |
| --- | --- |
| `cream`, `cream-light` | Page paper, panels, button faces, inputs |
| `navy`, `navy-soft` | Text, headings, ink lines and borders |
| `magenta`, `magenta-deep` | The one accent per view: shadows, the active tab, a badge |
| `sky`, `sky-deep` | The painted-sky band at the top of a page |
| `lavender`, `ink` | Cloud shade; body text |

**Components** in `globals.css`: `.btn-slant` (the slanted primary button;
put its label in a `<span>`), `.btn-slant-ghost` (secondary: italic uppercase
over an underline), `.panel` and `.panel-lift` (cream panel, navy rule, hard
offset shadow), `.sky-band` (a plain painted-sky band, for a spot that
cannot use `SiteShell`).

**Type:** Poppins 600 to 800 *italic* with tight tracking for headings,
buttons and the wordmark (`font-display font-extrabold italic`); Manrope for
body text (`font-body`). Small labels are upright, uppercase and widely
tracked. The wordmark is always lower case: **contrail**. The root layout
(`app/layout.tsx`) loads both fonts with `next/font` for every page, so a
section layout does not load them again.

**Do:** flat colour fields, hard offset shadows, italic display type, ink
outlines, one magenta accent per view, plenty of cream space.

**Don't:** magenta-filled buttons (magenta is a shadow or an accent, never a
fill), rounded "SaaS" cards, soft drop shadows, glassmorphism, gradient text,
purple-to-blue gradients, emoji icons, stock photos, dark surfaces on the home
page.

**The Contrail repository is the design's source of truth**,
<https://github.com/aequate/swp-contrail>. This section summarizes it. Read
the repository whenever it helps, as a main reference alongside this file,
and always when this file does not answer a design question or you are
unsure. The most useful files:

- `docs/design-direction.md`: the full design rules, palette, type,
  components, and the home page's scroll story and motion rules (copied here
  as `docs/design/contrail-design-direction.md`).
- `frontend/src/app/globals.css`: the original tokens and component classes.
- `frontend/src/components/`: the home page and its 3D scene.

Clone it next to this repository, read-only:
`git clone --depth 1 https://github.com/aequate/swp-contrail ../swp-contrail`.
Never commit Contrail's files into this repository except as part of the home
page migration below.

**The Contrail repository is private.** A copy of its design rules is kept in
this repository at
[docs/design/contrail-design-direction.md](docs/design/contrail-design-direction.md),
so the design is always readable. If you cannot clone the repository, work
from that copy and the itinerary pages, and tell the user to ask in the group
chat for access. Do not look for other ways to reach it.

## The home page: migrated, still to be wired

The home page is Contrail's 3D scroll story (three.js WebGPU, hand-tuned TSL
shaders, a 2D canvas world map, a MapLibre city view): about 9,000 lines that
were tuned by eye over many sessions. It has been ported from `swp-contrail`
into `frontend/src/components/{home,scene,site}` with its assets in
`frontend/public/`. **Do not rewrite or re-create it**; change it in small,
checked steps.

Done in the migration:

1. The components, assets, `vendor/makio-meshline`, the
   `copy-maplibre-worker.mjs` `predev`/`prebuild` scripts and the extra
   `globals.css` rules are in. `gsap` was dropped.
2. Contrail's demo hotel route moved out of `/api` to
   `app/home-data/hotels/[code]/route.ts`, so it never shadows the backend's
   `/api/hotels/*`. Keep Next route handlers out of `src/app/api/`
   (`api/weather` is the one exception).
3. The sky-blue page background is scoped to the home page
   (`body:has(.story)` in `globals.css`); every other page is cream.

Still to do:

4. Replace the remaining placeholder hotels and rooms with the backend's hotel
   search instead of `home-data/hotels` and `data/hotels.ts`. Homepage airport
   choices already come from `GET /api/airports`; its local coordinate catalogue
   is retained only for positioning official airports on the decorative globe.
5. Point the search panel's forms at this repo's real flight and hotel pages.

The home page carries the full 3D scroll story. Other pages use the flat
Contrail look described above, in the `SiteShell` frame; a page may add a
small 3D scene where it helps (the flight seat picker and the checkout and
flight confirmation kiosk do), reusing the models in `components/scene` and
`components/checkout`, loaded only on the client and paused off screen.

## Where things live

This is a map of the code, not of people: who works on what is agreed in the
team's group chat.

| Area | Folders |
| --- | --- |
| Auth, account, admin | `app/(auth)`, `app/admin`, `features/auth` |
| Blog | `app/blog`, `app/authors`, `features/blog` |
| Hotel bookings and reviews | `app/hotel-bookings`, `app/hotels`, `features/hotel-bookings` |
| Booking policies (PAY-02) | `app/checkout`, `features/booking-policies` |
| Itineraries | `app/itineraries`, `features/itineraries` |
| Flight bookings and the airline workspace | `app/flight-bookings`, `app/(auth)/account/airline`, `features/flight-bookings` |
| Notifications page and navbar bell | `app/notifications`, `features/notifications` |
| Payments and refunds | `app/checkout/[type]`, `features/payments`, `features/refunds` |
| Home page | `app/page.tsx`, `components/home`, `components/scene`, `public/` |
| Site frame (navbar, sky band, section links) | `components/site` |
| Shared frontend layer | `features/platform` |

Check `develop` and the open branches before starting something: it may
already be built or in progress.

**Shared files**, changed only with a note in the PR:
`frontend/src/app/globals.css`, `frontend/src/app/layout.tsx`,
`frontend/src/features/platform/*`, `frontend/src/components/site/*`,
`frontend/next.config.ts`,
`backend/src/app.module.ts`, `backend/src/main.ts`, and any `*.module.ts`
outside the module you are working on.
