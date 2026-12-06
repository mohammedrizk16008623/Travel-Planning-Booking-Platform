# Authentication and administration browser checks

These checks start the real Nest API against a fresh in-memory MongoDB replica set,
seed disposable accounts and content, start Next.js on a free local port, and drive
Chrome with Playwright. No existing database URI is accepted. SMTP is replaced with
an in-memory outbox so verification and recovery run without sending email. Stripe
uses a fake test key; these scenarios do not request payments. The database and
temporary uploads are removed when the runner finishes.

Install normal frontend/backend dependencies first. From the repository root in
PowerShell, install the browser driver outside the repository and build the API:

```powershell
$browserTools = Join-Path $env:TEMP 'travel-frontend-browser-tests'
npm install --prefix $browserTools --no-save --package-lock=false playwright@1.65.2
npm --prefix backend run build
node frontend/tests/run-browser.mjs
```

The default browser is installed Google Chrome. Set `PLAYWRIGHT_CHANNEL=msedge`
to use installed Microsoft Edge instead. Set `PLAYWRIGHT_PREFIX` if Playwright is
installed in another npm prefix. A first run downloads MongoDB 7.0.14; subsequent
runs reuse the binary. Close other Next development servers for this checkout
before running, because Next uses the checkout's `.next/dev` directory.

Use Node.js 22.6 or newer for `npm --prefix frontend test` (the unit checks use
Node's TypeScript stripping). `npm --prefix frontend run test:browser` runs the
browser suite. Scenario files are discovered by the `*.scenarios.mjs` suffix;
each feature PR adds its own scenarios. If installing backend dependencies only
for these tests, set `MONGOMS_DISABLE_POSTINSTALL=1` during `npm ci` to avoid
downloading an additional MongoDB version that this harness does not use.

Failures save screenshots, rendered HTML, and a JSON report under the ignored
`frontend/coverage/browser/` directory. The Next server log is stored there too.
Assertions cover browser behavior and persisted state in the disposable database,
including denied access, cookies, return navigation, account changes, moderation,
and administration.
