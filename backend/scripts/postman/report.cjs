'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { backend, output } = require('./routes.cjs');
const manifest = require(path.join(output, 'route-manifest.json'));
function read(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}
const newman = read(path.join(output, 'results/newman-summary.json'));
const swagger = read(path.join(output, 'results/swagger-audit.json'));
const unit = read(path.join(backend, 'coverage/jest-unit.json'));
const e2e = read(path.join(backend, 'coverage/jest-e2e.json'));
const observationFile = path.join(backend, 'coverage/http-observations.jsonl');
const observations = fs.existsSync(observationFile)
  ? fs
      .readFileSync(observationFile, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(JSON.parse)
  : [];
// Match static paths first, so /mine and /public/search never count as /:id.
const sorted = [...manifest.routes].sort(
  (a, b) =>
    (a.path.match(/:/g)?.length || 0) - (b.path.match(/:/g)?.length || 0),
);
function match(method, requestPath) {
  return sorted.find(
    (r) =>
      r.method === method &&
      new RegExp('^' + r.path.replace(/:[\w]+/g, '[^/]+') + '/?$').test(
        requestPath,
      ),
  );
}
const existing = new Map();
for (const observation of observations) {
  const route = match(observation.method, observation.path);
  if (!route) continue;
  if (!existing.has(route.key)) existing.set(route.key, []);
  existing.get(route.key).push(observation);
}
const passed = (e) =>
  e.actualStatus === e.expectedStatus &&
  !e.failedAssertions.length &&
  !e.scriptErrors?.length &&
  !e.requestError;
const successfulRoutes = new Set(
  (newman?.executions || [])
    .filter((e) => passed(e) && e.expectedStatus < 400)
    .map((e) => e.route),
);
const lines = [
  '# API testing coverage',
  '',
  `Inventory source: develop at \`${manifest.commit}\`. ${manifest.routes.length} registered application routes; ${manifest.scenarios.length} Postman scenarios.`,
  '',
  '## Actual execution',
  '',
];
if (newman) {
  lines.push(
    `Executed ${newman.timestamp} against a newly created local MongoDB 7.0.14 replica set and the real AppModule, guards, services, Mongoose models and upload storage. ${newman.executions.length} requests; ${newman.stats.assertions.total} assertions; ${newman.failures.length} recorded failures. Successful scenarios with all request assertions passing cover ${successfulRoutes.size}/${manifest.routes.length} routes. ${newman.commit === manifest.commit ? 'Execution commit matches the inventory.' : '**Execution commit does not match this inventory. Rerun before relying on these results.**'}`,
    '',
    'The exchange-rate cache uses deterministic test rates (USD=1, EGP=50, EUR=0.9, AED=3.67). No external provider call or real credentials are needed. Role fixtures exist only in the disposable database. Raw Newman reports are intentionally not exported because they contain passwords and cookies.',
    '',
  );
} else
  lines.push(
    'Postman tests have not been executed. Run `npm run postman:test`, then `npm run postman:report`. Generated requests are not evidence of passing tests.',
    '',
  );
for (const [name, result] of [
  ['Jest unit/integration', unit],
  ['Jest e2e', e2e],
]) {
  if (result)
    lines.push(
      `${name}: ${result.numPassedTests}/${result.numTotalTests} tests passed; ${result.numPassedTestSuites}/${result.numTotalTestSuites} suites passed; ${result.numFailedTests} failed, ${result.numPendingTests} pending.`,
      '',
    );
  else
    lines.push(`${name}: no machine-readable execution result available.`, '');
}
lines.push(
  '## Per-endpoint evidence',
  '',
  '“Existing HTTP” is based on actual requests captured from the existing Supertest suites, including responses and callback assertion outcomes. It does not infer coverage from filenames. Existing controller unit tests with mocked services and service-only unit tests are additional coverage but are not counted as HTTP execution. Postman success means at least one successful-status scenario completed with every assertion passing. Negative status columns list only passing scenarios. `Not executed` and `request only` are deliberately distinct.',
  '',
  '| Method and route | Existing HTTP: passing responses / suites | Postman generated scenarios | Postman success execution | Passing negative statuses |',
  '|---|---|---:|---|---|',
);
for (const route of manifest.routes) {
  const observed = (existing.get(route.key) || []).filter((o) => o.passed);
  const suiteNames = [...new Set(observed.map((o) => o.suite))];
  const old = observed.length
    ? [...new Set(observed.map((o) => o.status))].sort().join(', ') +
      '; ' +
      suiteNames.map((s) => `[${path.basename(s)}](../${s})`).join(', ')
    : 'No existing HTTP observation';
  const scenarios = manifest.scenarios.filter((s) => s.route === route.key);
  const executions = (newman?.executions || []).filter(
    (e) => e.route === route.key,
  );
  const state = successfulRoutes.has(route.key)
    ? 'Passed'
    : executions.length
      ? '**No passing success scenario**'
      : 'Not executed (request only)';
  const negatives =
    [
      ...new Set(
        executions
          .filter((e) => passed(e) && e.expectedStatus >= 400)
          .map((e) => e.actualStatus),
      ),
    ]
      .sort()
      .join(', ') || '—';
  lines.push(
    `| \`${route.key}\` | ${old} | ${scenarios.length} | ${state} | ${negatives} |`,
  );
}
lines.push(
  '',
  '## Existing-suite gaps and complementary checks',
  '',
  `Existing Supertest requests exercised ${[...existing.values()].filter((v) => v.some((o) => o.passed)).length}/${manifest.routes.length} routes with passing HTTP assertions. Routes with no passing existing HTTP observation:`,
  '',
);
const gaps = manifest.routes.filter(
  (r) => !(existing.get(r.key) || []).some((o) => o.passed),
);
lines.push(
  ...(gaps.length ? gaps.map((r) => `- \`${r.key}\``) : ['- None.']),
  '',
  'The existing auth controller tests directly invoke controller methods with a mocked AuthService. Existing itinerary/blog integration tests run real guards/controllers/services but substitute model/query and transaction implementations. Blog wiring tests use an unopened real Mongoose connection to check routing, guards and validation before database access. The existing root e2e suite runs only AppController/AppService. The Postman run complements these with a real disposable database, actual login cookies and session replacement/revocation, reference lookup, transactions, unique indexes, persisted CRUD verification, counters, clone independence, binary uploads/downloads and exact budget arithmetic.',
  '',
  'Focused validation and service unit cases remain in Jest; the collection samples DTO failures instead of duplicating every boundary test. Not covered by this collection: deterministic optimistic-concurrency races, 60-day and 5-image limits, oversized/invalid-signature upload variants, suspended/deactivated account lifecycle and hidden-content moderation, 30-minute inactivity/time expiry, refresh-cookie-only logout fallback, rollback injection and FX provider failure/stale-cache behavior. Several of those are already checked with controlled mocks in Jest. No admin lifecycle endpoints are invented to create such states. Production/network/performance behavior is not claimed.',
  '',
);
lines.push('## Swagger parity and documentation gaps', '');
if (swagger) {
  lines.push(
    `Runtime reflection found ${swagger.registeredRoutes} registered controller routes. Swagger exposes ${swagger.openApiOperations} operations. Missing: ${swagger.missing.length}; extra: ${swagger.extra.length}. The runner fails if registered route or Swagger operation parity changes.`,
    '',
    '| Operation | Incomplete documentation |',
    '|---|---|',
  );
  for (const item of swagger.incomplete)
    lines.push(`| \`${item.route}\` | ${item.gaps.join('; ')} |`);
} else lines.push('Not yet compared against a running application.');
lines.push(
  '',
  'The audit uses the same DocumentBuilder configuration and SwaggerModule setup as main.ts; it does not add metadata that could conceal production documentation gaps. Swagger UI redirects/assets and implicit Express HEAD handling are infrastructure rather than additional controller endpoints. No business logic was changed.',
  '',
  '## Reproduce',
  '',
  '```sh',
  'cd backend',
  'npm ci',
  'npm run postman:generate',
  'npm run postman:existing-tests',
  'npm run postman:test',
  'npm run postman:report',
  '```',
  '',
  'Sanitized execution artifacts are written to ignored `postman/results/`; Jest observations/results to ignored `coverage/`. This tracked report contains status and coverage evidence only, never temporary passwords, cookies or JWT secrets.',
);
fs.writeFileSync(path.join(output, 'COVERAGE.md'), lines.join('\n') + '\n');
console.log(
  `Coverage report written: ${successfulRoutes.size}/${manifest.routes.length} Postman success routes, ${existing.size} existing HTTP route observations.`,
);
