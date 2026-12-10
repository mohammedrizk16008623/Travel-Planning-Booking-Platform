# Hotel booking and review pages (frontend)

Milestone 2 frontend for the hotel requirements. The backend rows stay in
[coverage.md](coverage.md); this page lists which screens use them.

| Requirement | Page | What it does | Endpoints used |
|---|---|---|---|
| HTL-16, HTL-18 | `/hotel-bookings/new` | Choose guests per room, accept the policy, hold the rooms for 10 minutes, then continue to checkout | `POST /api/hotel-bookings` |
| HTL-20 | `/hotel-bookings` | My reservations grouped as Upcoming, Past and Cancelled | `GET /api/hotel-bookings` |
| HTL-17, HTL-20 | `/hotel-bookings/[id]` | Reservation details with reference and status, hold countdown, and a link back to checkout while payment is pending | `GET /api/hotel-bookings/{id}` |
| HTL-21 | `/hotel-bookings/[id]` | Shows the refund first, asks for confirmation, then cancels the whole reservation | `GET /api/hotel-bookings/{id}/cancellation-preview`, `POST /api/hotel-bookings/{id}/cancel` |
| HTL-23 | `/hotel-bookings/[id]` | Rating and review form for a Completed reservation | `POST /api/hotel-bookings/{id}/review` |
| HTL-22 | `/hotels/[id]/reservations` | Hotel moderator's reservation list, filtered by status and paginated | `GET /api/hotels/{id}/reservations` |
| HTL-24 | `/hotels/[id]/reviews` | Average rating and paginated reviews, newest first | `GET /api/hotels/{id}/reviews` |
| HTL-26 | `/hotels/[id]/reviews` | Hotel moderator reply to a review | `POST /api/reviews/{id}/reply` |

All pages use the Contrail styles (GEN-17), show loading, empty and error states
(GEN-04, GEN-16), ask for confirmation before cancelling (GEN-03) and show
validation messages on their forms (GEN-02).