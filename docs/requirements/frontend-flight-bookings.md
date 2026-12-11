# Flight booking pages (frontend)

Milestone 2 frontend for the flight booking, airline moderator and
notification requirements. The backend rows stay in [coverage.md](coverage.md);
this page lists which screens use them.

| Requirement | Page | What it does | Endpoints used |
|---|---|---|---|
| FLT-22 | `/flight-bookings/new` | Pick a cabin on a 3D cutaway of the plane (or the cabin list), choose adults, children and lap infants, see the live total, then hold the seats for 10 minutes | `GET /api/flights/{id}`, `POST /api/flight-bookings/hold` |
| FLT-19 | `/flight-bookings/[id]/passengers` | One boarding-pass card per passenger: name, date of birth, nationality, passport or ID (passport and expiry when the trip crosses a border), extra bags up to the airline's limit, policy acceptance; the hold countdown stays on screen | `GET /api/flight-bookings/{id}`, `POST /api/flight-bookings` |
| FLT-21 | `/flight-bookings/[id]/review` | Booking summary before payment: legs, passengers, bags and a receipt with the fare per passenger type, the bag fees and the total; then on to `/checkout/flight/{id}/payment` | `GET /api/flight-bookings/{id}` |
| FLT-23 | `/flight-bookings/[id]/confirmation` | Reference, a boarding pass printed by the 3D kiosk, the passengers with ticket numbers, and the e-ticket PDF download | `GET /api/flight-bookings/{id}/confirmation`, `GET /api/flight-bookings/{id}/e-ticket` |
| FLT-25 | `/flight-bookings` | My flights on a departures board, grouped as Upcoming, Awaiting payment, Past and Cancelled, 10 per page | `GET /api/flight-bookings` |
| FLT-25 | `/flight-bookings/[id]` | Full booking: route, status, legs, passengers, receipt, hold countdown while payment is pending, the airline's refund tiers | `GET /api/flight-bookings/{id}` |
| FLT-26 | `/flight-bookings/[id]` | Shows the refund first, asks for confirmation, then cancels; blocked after departure | `GET /api/flight-bookings/{id}/cancellation-preview`, `POST /api/flight-bookings/{id}/cancel` |
| FLT-06, FLT-29 | `/account/airline` | Airline moderator overview: the airline's flights with seats left per cabin, its refund tiers and bag policy, and cancelling a Scheduled flight (with confirmation) | `GET /api/airlines/mine`, `GET /api/flights/mine`, `POST /api/flights/{id}/cancel` |
| FLT-29 | `/account/airline/flights/[id]` | One flight's bookings filtered by status, seats remaining per cabin, passenger CSV export, and cancelling the flight | `GET /api/flights/{id}/bookings`, `GET /api/flights/{id}/passengers/export`, `POST /api/flights/{id}/cancel` |
| FLT-09 | `/account/airline/policy` | Edit the cancellation tiers (unique day thresholds, 0 to 100%) | `PUT /api/airlines/{id}/cancellation-policy` |
| GEN-01 | Navbar bell, `/notifications` | Unread count in the navbar; the list (all or unread), mark one or all as read, delete with confirmation, a link to the booking | `GET /api/notifications/unread-count`, `GET /api/notifications`, `PATCH /api/notifications/{id}/read`, `PATCH /api/notifications/read-all`, `DELETE /api/notifications/{id}` |

`GET /api/airlines/mine` and `GET /api/flights/mine` were added to the backend
for the moderator overview (airline moderator role only; FLT-06, FLT-29).

Not used by a page yet: the optional FLT-27 change flight
(`PATCH /api/flight-bookings/{id}/change-flight`) and FLT-28 seat selection
(`PATCH /api/flight-bookings/{id}/seat`, `GET /api/flight-bookings/{id}/seats`).

All pages use the Contrail styles (GEN-17), fit a 390 px phone, show loading,
empty and error states (GEN-04, GEN-16), ask for confirmation before
cancelling or deleting (GEN-03) and show validation messages on their forms
(GEN-02). Animations stop under "reduce motion".

## Trying it by hand

With the backend running and the admin seeded, `npm run seed:flight-demo` in
`backend/` creates a demo airline, its moderator, three flights and a
traveller through the backend's own routes, and prints the sign-ins and the
links that start a booking. Running it again reuses them (set `DEMO_PASSWORD`
in `backend/.env` to the password it printed). Ask the team before running it
against the shared database.
