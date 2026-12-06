# Requirements

The official requirements workbook defines what the platform must do. This folder tracks where each requirement lives in the code.

- [coverage.md](coverage.md): every workbook requirement (ACC, FLT, HTL, PAY, ITN, BLG, GEN) with its endpoints, notes and status, followed by the optional bonus requirements that are built.
- [frontend-auth.md](frontend-auth.md): implemented Milestone 2 authentication, account pages and role entry points (Sam).
- [frontend-admin-accounts.md](frontend-admin-accounts.md): implemented account, moderator, provider and booking administration (Sam).
- [frontend-admin-moderation.md](frontend-admin-moderation.md): implemented content moderation, audit logs and provider analytics (Sam).

The API itself is documented in Swagger at `/api/docs` when the backend runs. Almost every endpoint summary names the requirement IDs it serves, so searching Swagger for an ID such as `FLT-22` finds its endpoints. Cross-module contracts are in [../api](../api).

## Keeping it current

When a requirement is implemented or changed:

1. Put its ID in the endpoint's Swagger summary or description (`@ApiOperation`).
2. Update its row in `coverage.md`: endpoints, status and, for requirements without an endpoint of their own, a note saying where the backend does it.

Statuses:

- **Done**: implemented in the backend and covered by tests.
- **Milestone 2 (frontend)**: a UI requirement, built with the Next.js frontend.
