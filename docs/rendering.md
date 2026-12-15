# Rendering choices (section 9 of the brief)

The frontend is Next.js 16 with `cacheComponents: true`. Every page is split in
two: a **static shell** built once (the frame, headings, forms, the loading
state) and the parts that need data, which sit in `<Suspense>` and are
**rendered on the server for each request** and streamed in. `next build` marks
these pages `◐ Partial Prerender`. Interactive parts are Client Components.

| Page | Brief suggests | What we do | Why |
| --- | --- | --- | --- |
| Published post `/blog/[id]`, author `/authors/[id]`, public trip `/itineraries/public/[id]` | ISR / static | Static shell, content per request | An author can make a trip private, an admin can hide a post and an account can be deactivated at any moment, and it must disappear at once (ITN-20, GEN-10, ACC-12, BLG-12). A cached page could keep showing it until it revalidates. The shell is still served immediately, and the HTML holds the full post with its metadata for search engines. |
| Blog list and search, public trip search, flight and hotel search | Dynamic SSR | Static shell, results per request | Results depend on the address, and on seats and rooms that change by the minute. |
| My bookings, private trips, dashboards, admin | Dynamic SSR | Static shell, data per request after `requireUser` | Private to the signed-in person, so never cached or shared. |
| Blog editor, trip editor, forms, likes and comments | Client Components | Client Components inside a server-rendered page | They react to typing and clicks. The server sends the first state, and `router.refresh()` brings back its numbering, dates and totals after a change. |
| 3D scenes (home page, seat picker, kiosk) | none | Client only, loaded on demand | They need WebGPU or WebGL. Each has a plain HTML version for browsers without it. |
| `/checkout`, "page not found" | none | Fully static | No data at all. |
| `/api/weather` | none | Static, revalidated every 3 hours | Public weather for the decorative map: the one place where a cached copy is right. |

Server Components call the backend with the visitor's cookies
(`features/platform/server.ts`). Client Components call `/api/*` on the same
origin, which `next.config.ts` forwards, so the httpOnly cookies never reach
JavaScript (ACC-19).

The route table of the last production build is in
[next-build.txt](next-build.txt). To make it again, run `npm run build` in
`frontend/` with the backend running.
