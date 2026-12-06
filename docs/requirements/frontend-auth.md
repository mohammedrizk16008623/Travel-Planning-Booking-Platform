# Sam: authentication and account frontend

Milestone 2 implementation for ACC-01, ACC-04, ACC-05, ACC-06, ACC-07a,
ACC-08, ACC-09, ACC-10, ACC-11, ACC-12, ACC-13, ACC-18 and ACC-19, plus
optional ACC-02 and ACC-07. The verified route assignment takes precedence
over the workload image's inconsistent mandatory/optional counts.

| Page | API integration / behavior |
|---|---|
| `/register` | `POST /api/auth/register`; name, email, password and mandatory consent; registration does not create a session |
| `/login` | `POST /api/auth/login`; backend lockout/suspension messages, role landing, safe local `next` destination |
| `/change-temporary-password` | `POST /api/auth/change-temporary-password`; mandatory first-login replacement after moderator creation or admin reset |
| `/account` | `GET /api/auth/me`, `GET/PATCH/DELETE /api/users/me`, `PATCH /api/auth/change-password`, `POST /api/auth/logout` |
| `/account/hotel`, `/account/airline`, `/admin` | Role-specific entry pages; server checks and backend authorization remain authoritative |
| `/session/refresh` | Browser `POST /api/auth/refresh`; recovers expired access cookies, returns to login when the session is ended or inactive |
| `/verify-email` | Explicit verification using `GET /api/auth/verify-email?token=...` for emailed links, or `POST /api/auth/verify-email` for manually entered codes |
| `/resend-verification` | `POST /api/auth/resend-verification`; email/password, backend rate-limit and delivery errors |
| `/forgot-password`, `/reset-password` | `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`; preserves generic account-discovery response and accepts the emailed code |

The shared client calls the existing same-origin `/api` rewrite. Tokens stay in
the backend's Secure, HttpOnly cookies; no token is copied into Web Storage.
SSR reads forward cookies with `cache: no-store`, behind Suspense boundaries
compatible with the project's Cache Components configuration. Refreshes are
deduplicated within a browser tab and occur on demand, without a background
keep-alive that would defeat the 30-minute inactivity rule.

Authentication transitions perform a full navigation to discard retained UI
from a previous session. Account deactivation requires password confirmation,
honors the backend's booking conflicts, clears both cookie paths, and invalidates
cached public blog/author pages after success. Password changes require a new
login. Moderator landing pages provide account/security management; inventory
and reservation tools remain owned by the assigned flight/hotel teammates.

Only traveller registration is exposed. Administrator accounts remain seeded;
moderator creation is delivered in the account-administration feature. The admin
entry page links to the administration routes delivered in the following PRs.

Profile currency options match `backend/scripts/seed-reference-data.cjs`; the
backend revalidates them. No new API endpoint is invented. Display currency does
not change the platform booking settlement currency. Optional email flows need
the existing backend SMTP configuration; the UI reports unavailable delivery.

## Running and checking

Run the backend on port 3000 and the frontend with `npm run dev -- -p 3001`.
Set the server-only `BACKEND_URL` when the API is elsewhere. Existing setup
instructions and `.env.example` describe the backend configuration.

- `npm --prefix frontend run lint`
- `npm --prefix frontend test` (Node 22.6+)
- `npm --prefix frontend run build`
- Browser integration instructions: [frontend/tests/README.md](../../frontend/tests/README.md)

The browser harness uses real Nest controllers/services and a disposable MongoDB
replica set. It captures test email in memory and does not use the team's Atlas
database. Tests assert persisted state, cookie flags, return navigation,
authorization, refresh/inactivity, password changes, and deactivation safeguards.

Next.js and its ESLint configuration were patched from 16.4.3 to 16.4.6 after
the production build flagged the existing version. Compatible transitive
security fixes are locked; the frontend dependency audit reports zero findings.
Development logging excludes password-bearing server action arguments and
verification/reset URLs containing codes.
