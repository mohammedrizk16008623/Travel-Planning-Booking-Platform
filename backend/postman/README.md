# Postman API regression testing

The collection contains every application HTTP endpoint on `develop`, organized by module and ordered into workflows. It requires no paid Postman features. See [API-INVENTORY.md](API-INVENTORY.md) for DTOs, routes, guards and statuses, and [COVERAGE.md](COVERAGE.md) for executed results and gaps.

## Run everything automatically

Use Node.js 20.19 or newer (validated here with Node.js 24.13).

From the repository root:

```sh
cd backend
npm ci
npm run postman:test
```

This builds the backend, starts a fresh local MongoDB **replica set** using `mongodb-memory-server`, seeds a small canonical location subset, deterministic exchange rates and an admin-role fixture, starts the real AppModule on a free loopback port, runs Newman, and closes the API/database afterward. It uses temporary uploads and a freshly generated JWT secret. Your configured `MONGODB_URI`, JWT secret, uploads and development data are not used. It never accepts a target database URI or drops a shared database. Replica-set support is necessary because the application uses transactions.

The first run needs internet access to download MongoDB 7.0.14 (the Windows download is approximately 592 MB) and enough disk space for its cached binary and temporary database. Docker and a separately installed MongoDB are unnecessary. If downloads are blocked, configure `mongodb-memory-server`'s `MONGOMS_SYSTEM_BINARY` to a compatible local MongoDB executable. A failure to start/download the database is a failed setup, not a test pass.

Newman exits nonzero on an assertion/script/request failure, missing execution or missing successful endpoint coverage. The sanitized result is `postman/results/newman-summary.json`; it omits request bodies, cookies and credentials. The runner also compares registered controller routes against both the manifest and runtime Swagger specification. A new endpoint requires updating the generator/workflow and regenerating artifacts.

## Import into Postman and use Collection Runner

1. Import [travel-api.postman_collection.json](travel-api.postman_collection.json) and [sandbox.postman_environment.json](sandbox.postman_environment.json). The committed environment is a safe template with blank credentials and `http://localhost:3000` as the default.
2. In `backend/`, run `npm run postman:serve`. Leave it running. It creates a fresh isolated database and serves the test API at `http://127.0.0.1:3100`. If that port is occupied, stop the other process or use the automatic runner, which chooses a free port.
3. Import the generated **local** environment at `backend/postman/results/local.postman_environment.json` and select it. It contains only disposable fixture credentials and the server's random sandbox handshake key. Keep it private and never commit/export it. It is removed when the server stops normally.
4. Configure Postman's working directory as the repository's **backend** folder and enable access to files there. Upload requests use the included `postman/fixtures/pixel.png`. If your Postman version needs an explicit file selection after import, select that fixture for requests with a file upload; the automated Newman command resolves it directly.
5. Open Collection Runner, select the **whole collection**, all folders, **one iteration**, in the supplied order. Run it. Each run generates a unique traveller/email, creates its own objects, captures IDs and checks state across subsequent GETs. Do not reorder requests, select only a later folder, or run iterations concurrently against one session.
6. Stop the server with Ctrl+C afterward. The ephemeral database and uploads are discarded, including any users left by the run. Repeat `postman:serve` and import its new local environment for the next session.

The collection checks a random response header from the disposable harness before any mutations. It refuses to send subsequent requests without that successful handshake and accepts only loopback HTTP URLs. This keeps the collection tied to the dedicated test database. The ordinary server started by `npm run start:dev` does not emit that test header. No production-only route or test-only API endpoint was added.

Login's actual success status is **201**. It sets `access_token` (path `/`) and `refresh_token` (path `/api/auth`) cookies; JWTs are not returned in JSON. The collection reads `Set-Cookie`, keeps access cookies in run-local `pm.variables`, and sends the appropriate `Cookie` header. The request cookie jar is disabled to isolate traveller, guest and seeded-role requests. Guests send an invalid cookie so authentication probes cannot accidentally inherit the traveller's session. Dynamic object IDs are also captured in reusable collection variables and shadowed in run-local variables to prevent old IDs being reused on a fresh run. Logout verifies server-side invalidation by replaying the captured old cookie.

## Regenerate and inspect coverage

```sh
npm run postman:generate
npm run postman:existing-tests
npm run postman:test
npm run postman:report
```

`postman:generate` reads TypeScript controller decorators and DTO definitions and recreates the collection, environment template, manifest, inventory and PNG fixture. Run it on updated `develop` or a branch based on it whose `backend/src` still matches `develop`. The manifest records the `develop` API source commit independently of commits to these testing tools. It fails when a discovered endpoint has no authored successful scenario. Do not hand-edit generated JSON; edit `scripts/postman/generate.cjs` and regenerate. Review regenerated changes when routes or DTOs change. Both run commands first validate script syntax, route/DTO freshness and sandbox guard behavior in the actual Newman runtime.

`postman:existing-tests` runs the existing Jest and Supertest suites with an optional observation hook, recording actual HTTP routes/statuses in ignored `coverage/`. Existing test sources are unchanged. `postman:report` combines these observations with the sanitized Newman results and Swagger audit to regenerate the tracked coverage report. Generated requests alone are not reported as passed.

The collection includes success/structure checks; DTO and query validation; protected-route 401/403 checks; resource 404 checks; duplicate-email/duplicate-like and itinerary conflicts; itinerary/day/activity/budget/transport workflows; publication, search, attachment, tags, authors, comments, likes and images; deletion verification; and logout/revocation. Scope limitations and Swagger documentation gaps are explicitly listed in the coverage report. Currency-conversion fixtures are synthetic testing values, not current exchange rates.
