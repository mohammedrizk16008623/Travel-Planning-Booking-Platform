# API testing coverage

Inventory source: develop at `253a58bd48fba2944f44f713061b486e42b0570e`. 46 registered application routes; 264 Postman scenarios.

## Actual execution

Executed 2026-11-06T12:02:26.649Z against a newly created local MongoDB 7.0.14 replica set and the real AppModule, guards, services, Mongoose models and upload storage. 264 requests; 804 assertions; 0 recorded failures. Successful scenarios with all request assertions passing cover 46/46 routes. Execution commit matches the inventory.

The exchange-rate cache uses deterministic test rates (USD=1, EGP=50, EUR=0.9, AED=3.67). No external provider call or real credentials are needed. Role fixtures exist only in the disposable database. Raw Newman reports are intentionally not exported because they contain passwords and cookies.

Jest unit/integration: 482/482 tests passed; 26/26 suites passed; 0 failed, 0 pending.

Jest e2e: 1/1 tests passed; 1/1 suites passed; 0 failed, 0 pending.

## Per-endpoint evidence

“Existing HTTP” is based on actual requests captured from the existing Supertest suites, including responses and callback assertion outcomes. It does not infer coverage from filenames. Existing controller unit tests with mocked services and service-only unit tests are additional coverage but are not counted as HTTP execution. Postman success means at least one successful-status scenario completed with every assertion passing. Negative status columns list only passing scenarios. `Not executed` and `request only` are deliberately distinct.

| Method and route | Existing HTTP: passing responses / suites | Postman generated scenarios | Postman success execution | Passing negative statuses |
|---|---|---:|---|---|
| `GET /` | 200; [app.e2e-spec.ts](../test/app.e2e-spec.ts) | 1 | Passed | — |
| `POST /api/auth/register` | No existing HTTP observation | 5 | Passed | 400, 409 |
| `POST /api/auth/login` | No existing HTTP observation | 6 | Passed | 400, 401 |
| `POST /api/auth/logout` | No existing HTTP observation | 4 | Passed | — |
| `PATCH /api/comments/:id` | 200, 401, 403, 404; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts), [blog.integration.spec.ts](../src/blog/blog.integration.spec.ts) | 8 | Passed | 400, 401, 403, 404 |
| `DELETE /api/comments/:id` | 204, 401; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts), [blog.integration.spec.ts](../src/blog/blog.integration.spec.ts) | 5 | Passed | 400, 401, 403, 404 |
| `GET /api/tags/:tag/posts` | 400; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts) | 2 | Passed | 400 |
| `GET /api/authors/:id` | 200, 400, 404; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts), [blog.integration.spec.ts](../src/blog/blog.integration.spec.ts) | 4 | Passed | 400, 404 |
| `GET /api/post-images/:fileName` | 404; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts) | 4 | Passed | 404 |
| `POST /api/posts` | 201, 400, 401, 403; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts), [blog.integration.spec.ts](../src/blog/blog.integration.spec.ts) | 4 | Passed | 400, 401, 403 |
| `GET /api/posts` | 200, 400; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts), [blog.integration.spec.ts](../src/blog/blog.integration.spec.ts) | 2 | Passed | 400 |
| `GET /api/posts/mine` | 401; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts) | 6 | Passed | 400, 401, 403 |
| `GET /api/posts/:id` | 200, 400, 404; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts), [blog.integration.spec.ts](../src/blog/blog.integration.spec.ts) | 8 | Passed | 400, 404 |
| `PATCH /api/posts/:id` | 200, 400, 401, 404; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts), [blog.integration.spec.ts](../src/blog/blog.integration.spec.ts) | 7 | Passed | 400, 401, 403, 404 |
| `DELETE /api/posts/:id` | 204, 401, 404; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts), [blog.integration.spec.ts](../src/blog/blog.integration.spec.ts) | 5 | Passed | 400, 401, 403, 404 |
| `POST /api/posts/:id/comments` | 201, 400, 401, 404; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts), [blog.integration.spec.ts](../src/blog/blog.integration.spec.ts) | 6 | Passed | 400, 401, 403, 404 |
| `POST /api/posts/:id/like` | 201, 401, 409; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts), [blog.integration.spec.ts](../src/blog/blog.integration.spec.ts) | 6 | Passed | 400, 401, 403, 404, 409 |
| `DELETE /api/posts/:id/like` | 200, 401, 404; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts), [blog.integration.spec.ts](../src/blog/blog.integration.spec.ts) | 5 | Passed | 400, 401, 403, 404 |
| `POST /api/posts/:id/images` | 201, 400, 401, 409, 413; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts), [blog.integration.spec.ts](../src/blog/blog.integration.spec.ts) | 6 | Passed | 400, 401, 403, 404 |
| `DELETE /api/posts/:id/images/:imageId` | 401; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts) | 5 | Passed | 400, 401, 403, 404 |
| `PATCH /api/posts/:id/itinerary` | 401; [blog.wiring.spec.ts](../src/blog/blog.wiring.spec.ts) | 7 | Passed | 400, 401, 403, 404 |
| `POST /api/itineraries/:id/days/:dayId/activities` | 201, 400, 401; [activities.integration.spec.ts](../src/itineraries/activities.integration.spec.ts) | 7 | Passed | 400, 401, 403, 404 |
| `PATCH /api/activities/:id` | 200, 400; [activities.integration.spec.ts](../src/itineraries/activities.integration.spec.ts) | 8 | Passed | 400, 401, 403, 404 |
| `DELETE /api/activities/:id` | No existing HTTP observation | 5 | Passed | 400, 401, 403, 404 |
| `POST /api/activities/:id/images` | 201, 400, 413; [activities.integration.spec.ts](../src/itineraries/activities.integration.spec.ts) | 6 | Passed | 400, 401, 403, 404 |
| `DELETE /api/activities/:id/images/:imageId` | No existing HTTP observation | 5 | Passed | 400, 401, 403, 404 |
| `GET /api/activity-images/:fileName` | 200, 404; [activities.integration.spec.ts](../src/itineraries/activities.integration.spec.ts) | 4 | Passed | 404 |
| `POST /api/itineraries/:id/days/:dayId/budgets` | 201, 400, 404; [budgets.integration.spec.ts](../src/itineraries/budgets.integration.spec.ts) | 7 | Passed | 400, 401, 403, 404 |
| `PATCH /api/budgets/:id` | 400; [budgets.integration.spec.ts](../src/itineraries/budgets.integration.spec.ts) | 8 | Passed | 400, 401, 403, 404 |
| `DELETE /api/budgets/:id` | No existing HTTP observation | 5 | Passed | 400, 401, 403, 404 |
| `GET /api/itineraries/:id/budget-summary` | 200, 400, 401, 503; [budget-summary.integration.spec.ts](../src/itineraries/budget-summary.integration.spec.ts) | 9 | Passed | 400, 401, 403, 404 |
| `POST /api/itineraries` | 201, 400; [itineraries.integration.spec.ts](../src/itineraries/itineraries.integration.spec.ts), [itineraries.controller.spec.ts](../src/itineraries/itineraries.controller.spec.ts) | 4 | Passed | 400, 401, 403 |
| `GET /api/itineraries` | 200, 400, 401, 403; [itineraries.controller.spec.ts](../src/itineraries/itineraries.controller.spec.ts), [public-itineraries.integration.spec.ts](../src/itineraries/public-itineraries.integration.spec.ts) | 6 | Passed | 400, 401, 403 |
| `GET /api/itineraries/:id` | 400, 401, 404; [itineraries.integration.spec.ts](../src/itineraries/itineraries.integration.spec.ts), [itineraries.controller.spec.ts](../src/itineraries/itineraries.controller.spec.ts), [public-itineraries.integration.spec.ts](../src/itineraries/public-itineraries.integration.spec.ts) | 13 | Passed | 400, 401, 403, 404 |
| `PATCH /api/itineraries/:id` | 200, 400, 409; [itineraries.integration.spec.ts](../src/itineraries/itineraries.integration.spec.ts), [itineraries.controller.spec.ts](../src/itineraries/itineraries.controller.spec.ts) | 7 | Passed | 400, 401, 403, 404, 409 |
| `DELETE /api/itineraries/:id` | 204; [itineraries.controller.spec.ts](../src/itineraries/itineraries.controller.spec.ts) | 6 | Passed | 400, 401, 403, 404 |
| `POST /api/itineraries/:id/days` | 201, 400, 404, 409; [itinerary-days.integration.spec.ts](../src/itineraries/itinerary-days.integration.spec.ts) | 8 | Passed | 400, 401, 403, 404, 409 |
| `PATCH /api/itineraries/:id/days/reorder` | 200, 400; [itinerary-days.integration.spec.ts](../src/itineraries/itinerary-days.integration.spec.ts) | 6 | Passed | 400, 401, 403, 404 |
| `PATCH /api/itineraries/:id/days/:dayId` | 400; [itinerary-days.integration.spec.ts](../src/itineraries/itinerary-days.integration.spec.ts) | 7 | Passed | 400, 401, 403, 404 |
| `DELETE /api/itineraries/:id/days/:dayId` | 200; [itinerary-days.integration.spec.ts](../src/itineraries/itinerary-days.integration.spec.ts) | 5 | Passed | 400, 401, 403, 404 |
| `GET /api/itineraries/public/search` | 200, 400; [public-itineraries.integration.spec.ts](../src/itineraries/public-itineraries.integration.spec.ts) | 3 | Passed | 400 |
| `GET /api/itineraries/public/:id` | 200, 400, 404; [public-itineraries.integration.spec.ts](../src/itineraries/public-itineraries.integration.spec.ts) | 4 | Passed | 400, 404 |
| `POST /api/itineraries/:id/clone` | 401; [public-itineraries.integration.spec.ts](../src/itineraries/public-itineraries.integration.spec.ts) | 5 | Passed | 400, 401, 403, 404 |
| `POST /api/itineraries/:id/transport-costs` | 201, 400, 401, 404; [budgets.integration.spec.ts](../src/itineraries/budgets.integration.spec.ts) | 7 | Passed | 400, 401, 403, 404 |
| `PATCH /api/transport-costs/:id` | No existing HTTP observation | 8 | Passed | 400, 401, 403, 404 |
| `DELETE /api/transport-costs/:id` | No existing HTTP observation | 5 | Passed | 400, 401, 403, 404 |

## Existing-suite gaps and complementary checks

Existing Supertest requests exercised 38/46 routes with passing HTTP assertions. Routes with no passing existing HTTP observation:

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `DELETE /api/activities/:id`
- `DELETE /api/activities/:id/images/:imageId`
- `DELETE /api/budgets/:id`
- `PATCH /api/transport-costs/:id`
- `DELETE /api/transport-costs/:id`

The existing auth controller tests directly invoke controller methods with a mocked AuthService. Existing itinerary/blog integration tests run real guards/controllers/services but substitute model/query and transaction implementations. Blog wiring tests use an unopened real Mongoose connection to check routing, guards and validation before database access. The existing root e2e suite runs only AppController/AppService. The Postman run complements these with a real disposable database, actual login cookies and session replacement/revocation, reference lookup, transactions, unique indexes, persisted CRUD verification, counters, clone independence, binary uploads/downloads and exact budget arithmetic.

Focused validation and service unit cases remain in Jest; the collection samples DTO failures instead of duplicating every boundary test. Not covered by this collection: deterministic optimistic-concurrency races, 60-day and 5-image limits, oversized/invalid-signature upload variants, suspended/deactivated account lifecycle and hidden-content moderation, 30-minute inactivity/time expiry, refresh-cookie-only logout fallback, rollback injection and FX provider failure/stale-cache behavior. Several of those are already checked with controlled mocks in Jest. No admin lifecycle endpoints are invented to create such states. Production/network/performance behavior is not claimed.

## Swagger parity and documentation gaps

Runtime reflection found 46 registered controller routes. Swagger exposes 46 operations. Missing: 0; extra: 0. The runner fails if registered route or Swagger operation parity changes.

| Operation | Incomplete documentation |
|---|---|
| `GET /` | missing summary |
| `POST /api/auth/register` | missing summary; missing/empty JSON body schema; success response has no schema; undocumented errors: 400, 409 |
| `POST /api/auth/login` | missing summary; missing/empty JSON body schema; success response has no schema; undocumented errors: 400, 401, 403 |
| `POST /api/auth/logout` | missing summary; success response has no schema |
| `GET /api/itineraries/public/search` | success response has no schema |
| `GET /api/itineraries/public/:id` | success response has no schema; undocumented errors: 400 |
| `POST /api/itineraries/:id/clone` | success response has no schema; security requirement references undefined cookie scheme; undocumented errors: 400 |
| `POST /api/itineraries` | success response has no schema; security requirement references undefined cookie scheme |
| `GET /api/itineraries` | success response has no schema; security requirement references undefined cookie scheme; undocumented errors: 400 |
| `GET /api/itineraries/:id` | success response has no schema; security requirement references undefined cookie scheme; undocumented errors: 400 |
| `PATCH /api/itineraries/:id` | success response has no schema; security requirement references undefined cookie scheme; undocumented errors: 400 |
| `DELETE /api/itineraries/:id` | security requirement references undefined cookie scheme; undocumented errors: 400 |
| `POST /api/itineraries/:id/days` | success response has no schema; security requirement references undefined cookie scheme |
| `PATCH /api/itineraries/:id/days/reorder` | success response has no schema; security requirement references undefined cookie scheme |
| `PATCH /api/itineraries/:id/days/:dayId` | success response has no schema; security requirement references undefined cookie scheme |
| `DELETE /api/itineraries/:id/days/:dayId` | success response has no schema; security requirement references undefined cookie scheme; undocumented errors: 400 |
| `POST /api/itineraries/:id/days/:dayId/activities` | success response has no schema; security requirement references undefined cookie scheme |
| `PATCH /api/activities/:id` | success response has no schema; security requirement references undefined cookie scheme |
| `DELETE /api/activities/:id` | security requirement references undefined cookie scheme; undocumented errors: 400 |
| `POST /api/activities/:id/images` | success response has no schema; security requirement references undefined cookie scheme |
| `DELETE /api/activities/:id/images/:imageId` | success response has no schema; security requirement references undefined cookie scheme; undocumented errors: 400 |
| `POST /api/itineraries/:id/days/:dayId/budgets` | success response has no schema; security requirement references undefined cookie scheme |
| `PATCH /api/budgets/:id` | success response has no schema; security requirement references undefined cookie scheme |
| `DELETE /api/budgets/:id` | security requirement references undefined cookie scheme; undocumented errors: 400 |
| `POST /api/itineraries/:id/transport-costs` | success response has no schema; security requirement references undefined cookie scheme |
| `PATCH /api/transport-costs/:id` | success response has no schema; security requirement references undefined cookie scheme |
| `DELETE /api/transport-costs/:id` | security requirement references undefined cookie scheme; undocumented errors: 400 |
| `GET /api/itineraries/:id/budget-summary` | success response has no schema; security requirement references undefined cookie scheme |
| `POST /api/posts` | success response has no schema; security requirement references undefined cookie scheme |
| `GET /api/posts` | success response has no schema |
| `GET /api/posts/mine` | success response has no schema; security requirement references undefined cookie scheme; undocumented errors: 400 |
| `GET /api/posts/:id` | success response has no schema; security requirement references undefined cookie scheme; undocumented errors: 400 |
| `PATCH /api/posts/:id` | success response has no schema; security requirement references undefined cookie scheme |
| `DELETE /api/posts/:id` | security requirement references undefined cookie scheme; undocumented errors: 400 |
| `POST /api/posts/:id/comments` | success response has no schema; security requirement references undefined cookie scheme |
| `POST /api/posts/:id/like` | success response has no schema; security requirement references undefined cookie scheme |
| `DELETE /api/posts/:id/like` | success response has no schema; security requirement references undefined cookie scheme; undocumented errors: 400 |
| `POST /api/posts/:id/images` | success response has no schema; security requirement references undefined cookie scheme |
| `DELETE /api/posts/:id/images/:imageId` | success response has no schema; security requirement references undefined cookie scheme; undocumented errors: 400 |
| `PATCH /api/posts/:id/itinerary` | success response has no schema; security requirement references undefined cookie scheme |
| `PATCH /api/comments/:id` | success response has no schema; security requirement references undefined cookie scheme |
| `DELETE /api/comments/:id` | security requirement references undefined cookie scheme; undocumented errors: 400 |
| `GET /api/tags/:tag/posts` | success response has no schema |
| `GET /api/authors/:id` | success response has no schema; undocumented errors: 400 |

The audit uses the same DocumentBuilder configuration and SwaggerModule setup as main.ts; it does not add metadata that could conceal production documentation gaps. Swagger UI redirects/assets and implicit Express HEAD handling are infrastructure rather than additional controller endpoints. No business logic was changed.

## Reproduce

```sh
cd backend
npm ci
npm run postman:generate
npm run postman:existing-tests
npm run postman:test
npm run postman:report
```

Sanitized execution artifacts are written to ignored `postman/results/`; Jest observations/results to ignored `coverage/`. This tracked report contains status and coverage evidence only, never temporary passwords, cookies or JWT secrets.
