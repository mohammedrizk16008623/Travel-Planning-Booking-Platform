# Sam: account, provider and booking administration

Milestone 2 frontend for ACC-07a, ACC-13, ACC-14, ACC-15, ACC-16 and ACC-17.
Depends on the shared authentication/account frontend. Every page verifies the
administrator role on the server; API guards independently enforce access.

| Page | API integration |
|---|---|
| `/admin/accounts` | `GET /api/admin/accounts`; name/email search, role/status filters, ten-row pagination |
| Account actions | `PATCH /api/admin/accounts/:id/suspend`, `PATCH /api/admin/accounts/:id/reactivate`; confirmation, backend errors, refreshed list and public blog caches |
| Password reset | `POST /api/admin/users/:id/reset-password`; confirmed reset, generated temporary password shown until dismissed |
| `/admin/moderators` | `POST /api/admin/moderators`; name, email, moderator role, exactly one provider ID and temporary password |
| `/admin/providers` | `PATCH /api/admin/providers/:type/:id/deactivate` and `/reactivate`; separate from moderator suspension, confirmation and authoritative result |
| `/admin/bookings` | `GET /api/admin/bookings`; flight/hotel, status and inclusive UTC departure/check-in date filters, pagination and booking details |

The current API has no provider directory endpoint. Moderator and provider forms
therefore accept a validated provider ID; booking details link directly to the
provider availability form with its type and ID. These operations do not create
hotels/airlines or change confirmed bookings. Account list actions protect seeded
administrators and do not offer reactivation of self-deactivated accounts.

Private lists use dynamic SSR under Suspense; forms and confirmation dialogs are
client components. Flight times use the backend's airport-local representations.
Booking amounts display the stored currency. Empty lists, loading, invalid date
ranges, expired sessions and server failures have recovery actions.

Validation: frontend lint, TypeScript, production build and the browser scenarios
in `frontend/tests/admin-accounts.scenarios.mjs`, using the disposable API sandbox.
Those scenarios check moderator assignment and first login, account pagination,
suspension/reactivation/reset, provider activation and preservation of confirmed
bookings. See [test instructions](../../frontend/tests/README.md).
