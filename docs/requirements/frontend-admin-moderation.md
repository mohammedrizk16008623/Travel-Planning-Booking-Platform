# Sam: moderation, audit logs and provider analytics

Milestone 2 frontend for GEN-10, GEN-07 and optional BON-01. Uses the shared
authentication and administration shell. All data reads and mutations are admin
only, with backend authorization independent of the frontend guard.

| Page | API integration |
|---|---|
| `/admin/reports` | `GET /api/admin/reports`, `PATCH /api/admin/reports/:id`; status filters, pagination, dismiss/hide/delete confirmation |
| `/admin/content` | Content-type and ID lookup for posts, comments, reviews and itineraries |
| `/admin/content/:type/:id` | `GET /api/admin/content/:type/:id`, `PATCH .../hide`, `DELETE ...`; rendered content, media, metadata and confirmation |
| `/admin/audit-logs` | `GET /api/admin/audit-logs`; action and inclusive UTC date filters, pagination and action details |
| `/admin/analytics` | `GET /api/admin/analytics/providers`; inclusive date period, provider type, totals and per-provider bookings/revenue/refunds |

The backend resolves related reports and records administrative audit events.
After successful moderation, the frontend invalidates public blog cache tags so
hidden/deleted content does not remain visible in cached post or author pages.
Content is rendered as text; user content is not inserted as HTML. Attachment
URLs are restricted to the existing same-origin media routes.

Analytics reports the backend's settlement currency, counts bookings by payment
date, and explains that later cancellations/refunds refer to that paid cohort.
Dates and pagination are validated, and zero-result/error states are explicit.
Private data uses dynamic SSR under Suspense; client components handle filters
and confirmed mutations.

Validation: frontend lint, TypeScript, production build, date/pagination unit
checks and `frontend/tests/moderation.scenarios.mjs` against real Nest services
and a disposable MongoDB replica set. See [test instructions](../../frontend/tests/README.md).
