# Hotel pages (frontend)

Milestone 2 frontend for the hotel requirements. The backend rows stay in
[coverage.md](coverage.md); this page lists which screens use them.

| Requirement | Page | What it does | Endpoints used |
|---|---|---|---|
| HTL-11, HTL-12 | `/hotels` | Search by city or country, dates, guests and rooms; filter by price per night and rating; sort by price or rating; 10 results per page | `GET /api/hotels/search` |
| HTL-02, HTL-15 | `/hotels/[id]` | Hotel profile, photos, amenities, check-in/out times and cancellation tiers; with dates, the free rooms with total stay price, selectable and handed to `/hotel-bookings/new` | `GET /api/hotels/{id}` (it embeds `GET /api/hotels/{id}/rooms/available`) |
| HTL-01 | `/admin/hotels/new` | Admin creates a hotel profile | `POST /api/hotels` |
| HTL-01, HTL-09, HTL-10 | `/account/hotel` | Moderator overview; edit the profile, upload and remove photos, set check-in/out times and cancellation tiers | `GET /api/hotels/mine`, `PATCH /api/hotels/{id}`, `POST /api/hotels/{id}/photos`, `DELETE /api/hotels/{id}/photos/{fileName}`, `PUT /api/hotels/{id}/policies` |
| HTL-03 to HTL-06 | `/account/hotel/rooms` | Add rooms; edit beds, occupancy and price; open, replace and block date ranges; deactivate, activate and delete rooms (with confirmation) | `POST /api/hotels/{id}/rooms`, `PATCH /api/hotels/{id}/rooms/{roomId}`, `DELETE /api/hotels/{id}/rooms/{roomId}`, `POST` and `PATCH /api/hotels/{id}/rooms/{roomId}/availability` |
| HTL-08 | `/account/hotel/calendar` | Each room's status for a chosen date range: Available, Booked (with reference) or Blocked | `GET /api/hotels/{id}/availability` |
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