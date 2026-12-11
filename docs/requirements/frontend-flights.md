# Flight frontend coverage

Ahmed Maher Elsafty's work is delivered as stacked requirement branches, beginning at `develop` with FLT-01 and continuing in numeric implementation order.

- FLT-01: administrator airline creation and assigned-moderator airline profile/logo editing.
- FLT-02: reusable official-airport selection using `GET /api/airports` and its IANA time-zone data, including the homepage flight planner; the local coordinate catalogue only places official results on its globe.
- FLT-03: airport-local flight scheduling.
- FLT-04: cabin class, capacity, fare and baggage allowance management.
- FLT-05: Scheduled-flight route, local-time, fare and capacity editing.
- FLT-08: airline extra-baggage policy editing.
- FLT-11: public one-way flight search, results, availability and pagination.
- FLT-12: round trips, adult/child/infant counts and cabin filtering. The traveller selects an outbound fare first, can paginate the return results without losing it, then selects the return fare; both flight IDs and cabins are handed to the shared booking journey.
- FLT-15: inclusive price filtering and sorting.
- FLT-17: public flight details, local times, cabins, baggage and cancellation tiers.
- FLT-28 (optional): outbound and return passenger seat selection.
- FLT-30: accurate status presentation and Scheduled-only booking/editing controls.

The backend does not expose an authenticated moderator's assigned airline or a list of that airline's flights. The moderator dashboard therefore accepts the assigned airline ID and uses explicit route parameters without persisting provider identifiers or authentication data in browser storage.

Booking hold, passenger submission and payment are owned by FLT-18 through FLT-25 and are outside this route allocation; the flight search stack hands off through flight/cabin selection without reimplementing those endpoints.
