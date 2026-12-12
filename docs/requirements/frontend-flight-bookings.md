# Flight booking pages (frontend)

Milestone 2 frontend for the flight booking, airline moderator and
notification requirements. The backend rows stay in [coverage.md](coverage.md);
this page lists which screens use them.

| Requirement | Page | What it does | Endpoints used |
|---|---|---|---|
| FLT-22 | `/flight-bookings/new` | Pick a cabin on a 3D cutaway of the plane (or the cabin list), choose adults, children and lap infants, see the live total, then hold the seats for 10 minutes | `GET /api/flights/{id}`, `POST /api/flight-bookings/hold` |
| FLT-22, FLT-28, FLT-19, FLT-21, PAY-01, FLT-23 | `/flight-bookings/new` (screens 768 px and wider, motion allowed) | The whole booking as one 3D journey: the plane flies through the sky with its roof open, pick a cabin; dive into it and tap seats on a 3D seat map (free, taken, selected), entering each passenger in a pop-up card; accept the policies; the plane flies off and a check-out kiosk appears behind a terminal window: the card slides into the reader, Stripe takes the card, the kiosk beeps and prints, and the boarding passes and links follow below. `?booking=` and `&payment_id=` in the address resume it after a reload or a 3-D Secure return. Phones and "reduce motion" keep the flat pages | `POST /api/flight-bookings/hold`, `GET /api/flight-bookings/{id}/seats`, `POST /api/flight-bookings`, `PATCH /api/flight-bookings/{id}/seat`, `GET /api/flight-bookings/{id}`, `POST /api/payments`, `GET /api/payments/{id}`, `GET /api/flight-bookings/{id}/confirmation` |
| FLT-19 | `/flight-bookings/[id]/passengers` | One boarding-pass card per passenger: name, date of birth, nationality, passport or ID (passport and expiry when the trip crosses a border), extra bags up to the airline's limit, policy acceptance; the hold countdown stays on screen | `GET /api/flight-bookings/{id}`, `POST /api/flight-bookings` |
| FLT-21 | `/flight-bookings/[id]/review` | Booking summary before payment: legs, passengers, bags and a receipt with the fare per passenger type, the bag fees and the total; then on to `/checkout/flight/{id}/payment` | `GET /api/flight-bookings/{id}` |
| FLT-23 | `/flight-bookings/[id]/confirmation` | Reference, a boarding pass printed by the 3D kiosk, the passengers with ticket numbers, and the e-ticket PDF download | `GET /api/flight-bookings/{id}/confirmation`, `GET /api/flight-bookings/{id}/e-ticket` |
| FLT-25 | `/flight-bookings` | My flights on a departures board, grouped as Upcoming, Awaiting payment, Past and Cancelled, 10 per page | `GET /api/flight-bookings` |
| FLT-25 | `/flight-bookings/[id]` | Full booking: route, status, legs, passengers, receipt, hold countdown while payment is pending, the airline's refund tiers | `GET /api/flight-bookings/{id}` |
| FLT-26 | `/flight-bookings/[id]` | Shows the refund first, asks for confirmation, then cancels; blocked after departure | `GET /api/flight-bookings/{id}/cancellation-preview`, `POST /api/flight-bookings/{id}/cancel` |
| FLT-27 | `/flight-bookings/[id]/change` | Page through same-airline options on the route, review the fare difference including current bag fees, and accept the displayed replacement policies. The same price changes at once, a cheaper flight is refunded, a dearer one holds the new seats for 10 minutes | `GET /api/flight-bookings/{id}`, `GET /api/flights/search`, `PATCH /api/flight-bookings/{id}/change-flight` |
| FLT-27, PAY-01, PAY-03 | `/flight-bookings/[id]/change/pay` | Pay the difference by card and resume after leaving the page. Verify the payment ID and booking with the backend even on a failed return. A late payment is refunded and the original flight stays. | `POST /api/payments`, `GET /api/payments/{id}` |
| FLT-06, FLT-29 | `/account/airline` | Airline moderator overview: the airline's flights with seats left per cabin, its refund tiers and bag policy, and cancelling a Scheduled flight (with confirmation) | `GET /api/airlines/mine`, `GET /api/flights/mine`, `POST /api/flights/{id}/cancel` |
| FLT-29 | `/account/airline/flights/[id]` | One flight's bookings filtered by status, seats remaining per cabin, passenger CSV export, and cancelling the flight | `GET /api/flights/{id}/bookings`, `GET /api/flights/{id}/passengers/export`, `POST /api/flights/{id}/cancel` |
| FLT-09 | `/account/airline/policy` | Edit the cancellation tiers (unique day thresholds, 0 to 100%) | `PUT /api/airlines/{id}/cancellation-policy` |
| GEN-01 | Navbar bell, `/notifications` | Unread count in the navbar; the list (all or unread), mark one or all as read, delete with confirmation, a link to the booking | `GET /api/notifications/unread-count`, `GET /api/notifications`, `PATCH /api/notifications/{id}/read`, `PATCH /api/notifications/read-all`, `DELETE /api/notifications/{id}` |

`GET /api/airlines/mine` and `GET /api/flights/mine` were added to the backend
for the moderator overview (airline moderator role only; FLT-06, FLT-29).

FLT-28 seat selection is used by the 3D journey on `/flight-bookings/new` and
by `/flight-bookings/[id]`.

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
