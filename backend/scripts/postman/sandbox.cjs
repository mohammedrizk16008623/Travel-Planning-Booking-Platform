'use strict';
// This harness never accepts a database URI. Every invocation owns a fresh replica set.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { once } = require('node:events');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { backend, output } = require('./routes.cjs');
const resultsDir = path.join(output, 'results');
const manifest = require(path.join(output, 'route-manifest.json'));
const serveOnly = process.argv.includes('--serve');
let replSet, app, uploads, localEnvironmentPath;
let closing;
async function close() {
  if (closing) return closing;
  closing = (async () => {
    if (app) await app.close();
    if (replSet) await replSet.stop();
    // Only remove the exact directory returned by mkdtemp; never a user-supplied path.
    if (
      uploads &&
      path.dirname(uploads) === os.tmpdir() &&
      path.basename(uploads).startsWith('travel-postman-')
    )
      fs.rmSync(uploads, { recursive: true, force: true });
    if (localEnvironmentPath) fs.rmSync(localEnvironmentPath, { force: true });
  })();
  return closing;
}
function verifyRoutes(document) {
  const { ModulesContainer } = require('@nestjs/core');
  const { RequestMethod } = require('@nestjs/common');
  const {
    PATH_METADATA,
    METHOD_METADATA,
  } = require('@nestjs/common/constants');
  const actual = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const ctor = wrapper.metatype;
      const prefix = Reflect.getMetadata(PATH_METADATA, ctor) || '';
      for (const name of Object.getOwnPropertyNames(ctor.prototype)) {
        const fn = ctor.prototype[name];
        if (typeof fn !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, fn);
        if (method === undefined) continue;
        const suffix = Reflect.getMetadata(PATH_METADATA, fn) || '';
        actual.push(
          `${RequestMethod[method]} /${[prefix, suffix].join('/').split('/').filter(Boolean).join('/')}`,
        );
      }
    }
  }
  const expected = manifest.routes.map((r) => r.key).sort();
  if (JSON.stringify([...new Set(actual)].sort()) !== JSON.stringify(expected))
    throw new Error(
      'Registered routes differ from manifest. Run npm run postman:generate and review new endpoints.',
    );
  const operations = Object.entries(document.paths).flatMap(([p, verbs]) =>
    Object.entries(verbs)
      .filter(([v]) =>
        ['get', 'post', 'patch', 'delete', 'put', 'head', 'options'].includes(
          v,
        ),
      )
      .map(([v, op]) => ({
        key: `${v.toUpperCase()} ${p.replace(/\{(\w+)\}/g, ':$1')}`,
        op,
      })),
  );
  const missing = expected.filter((k) => !operations.some((o) => o.key === k));
  const extra = operations
    .filter((o) => !expected.includes(o.key))
    .map((o) => o.key);
  const incomplete = operations
    .map(({ key, op }) => {
      const gaps = [];
      if (!op.summary) gaps.push('missing summary');
      const route = manifest.routes.find((r) => r.key === key);
      if (route?.params.some((p) => p.in === 'Body')) {
        const schema = op.requestBody?.content?.['application/json']?.schema;
        const resolved = schema?.$ref
          ? document.components?.schemas?.[schema.$ref.split('/').pop()]
          : schema;
        if (
          !resolved?.properties ||
          Object.keys(resolved.properties).length === 0
        )
          gaps.push('missing/empty JSON body schema');
      }
      if (
        route?.status !== 204 &&
        key !== 'GET /' &&
        !key.includes('images/:fileName')
      ) {
        const content = op.responses?.[String(route?.status)]?.content;
        if (!content || !Object.values(content).some((c) => c.schema))
          gaps.push('success response has no schema');
      }
      const schemes = Object.keys(document.components?.securitySchemes || {});
      if (
        op.security?.some((s) =>
          Object.keys(s).some((k) => !schemes.includes(k)),
        )
      )
        gaps.push('security requirement references undefined cookie scheme');
      const missingErrors =
        route?.errors.filter((code) => !op.responses?.[String(code)]) || [];
      if (missingErrors.length)
        gaps.push(`undocumented errors: ${missingErrors.join(', ')}`);
      return { route: key, gaps };
    })
    .filter((o) => o.gaps.length);
  const result = {
    registeredRoutes: actual.length,
    openApiOperations: operations.length,
    missing,
    extra,
    incomplete,
  };
  fs.writeFileSync(
    path.join(resultsDir, 'swagger-audit.json'),
    JSON.stringify(result, null, 2) + '\n',
  );
  if (missing.length || extra.length)
    throw new Error(
      'Swagger route parity failed; see results/swagger-audit.json',
    );
  console.log(
    `Route parity verified: ${actual.length} registered routes, ${operations.length} Swagger operations.`,
  );
}
async function run() {
  fs.mkdirSync(resultsDir, { recursive: true });
  if (!serveOnly)
    fs.rmSync(path.join(resultsDir, 'newman-summary.json'), { force: true });
  fs.rmSync(path.join(resultsDir, 'swagger-audit.json'), { force: true });
  console.log(
    'Starting disposable MongoDB 7.0.14 replica set (first run downloads MongoDB)...',
  );
  replSet = await MongoMemoryReplSet.create({
    binary: { version: '7.0.14' },
    replSet: {
      count: 1,
      storageEngine: 'wiredTiger',
      ip: '127.0.0.1',
      // Give mongod its own Windows process group so Ctrl+C reaches this harness first.
      // The harness then shuts down MongoDB and removes its temporary files normally.
      spawn: { windowsHide: true, detached: process.platform === 'win32' },
    },
  });
  uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'travel-postman-'));
  const sandboxKey = crypto.randomBytes(24).toString('hex');
  const rolePassword = 'Travel9!' + crypto.randomUUID();
  Object.assign(process.env, {
    MONGODB_URI: replSet.getUri('travel_postman_test'),
    JWT_SECRET: crypto.randomBytes(48).toString('hex'),
    NODE_ENV: 'test',
    UPLOADS_DIR: uploads,
    FXRATES_API_KEY: '',
    FXRATES_API_URL: 'http://127.0.0.1:1/disabled',
  });
  require('reflect-metadata');
  const { NestFactory } = require('@nestjs/core');
  const { ValidationPipe } = require('@nestjs/common');
  const { getConnectionToken } = require('@nestjs/mongoose');
  const { DocumentBuilder, SwaggerModule } = require('@nestjs/swagger');
  const { AppModule } = require('../../dist/app.module');
  app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
  // Match main.ts middleware and validation. The marker is test harness middleware only.
  app.use(require('cookie-parser')());
  app.use((_req, res, next) => {
    res.setHeader('X-Postman-Test-Sandbox', sandboxKey);
    next();
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  const config = new DocumentBuilder()
    .setTitle('Travel Planning and Booking API')
    .setDescription('REST API for the Travel Planning and Booking Platform')
    .setVersion('1.0')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);
  await app.init();
  const conn = app.get(getConnectionToken());
  await Promise.all(Object.values(conn.models).map((model) => model.init()));
  // Small canonical subset copied from scripts/seed-reference-data.cjs; never runs its .env loader.
  await conn.db.collection('countries').insertMany([
    { code: 'EG', name: 'Egypt', currency: 'EGP' },
    { code: 'FR', name: 'France', currency: 'EUR' },
    { code: 'US', name: 'United States', currency: 'USD' },
    { code: 'AE', name: 'United Arab Emirates', currency: 'AED' },
  ]);
  await conn.db.collection('cities').insertMany([
    { city_id: 'cairo', name: 'Cairo', country_code: 'EG' },
    { city_id: 'paris', name: 'Paris', country_code: 'FR' },
    { city_id: 'dubai', name: 'Dubai', country_code: 'AE' },
  ]);
  const now = new Date();
  await conn.db.collection('exchange_rates').insertOne({
    base: 'USD',
    rates: { USD: 1, EGP: 50, EUR: 0.9, AED: 3.67 },
    rateDate: now.toISOString().slice(0, 10),
    fetchedAt: now,
  });
  const {
    User,
    UserRole,
    UserStatus,
  } = require('../../dist/users/schemas/user.schema');
  const roleEmail = 'sandbox-admin@example.test';
  await conn.model(User.name).create({
    name: 'Sandbox role fixture',
    email: roleEmail,
    passwordHash: await require('bcrypt').hash(rolePassword, 12),
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
    termsAccepted: true,
    privacyAccepted: true,
  });
  verifyRoutes(document);
  // Postman UI gets a predictable port; automated execution uses a free ephemeral port.
  await app.listen(serveOnly ? 3100 : 0, '127.0.0.1');
  const baseUrl = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  const environment = {
    name: 'Travel API — disposable local sandbox',
    _postman_variable_scope: 'environment',
    values: Object.entries({
      baseUrl,
      sandboxKey,
      roleEmail,
      rolePassword,
    }).map(([key, value]) => ({
      key,
      value,
      enabled: true,
      type: key === 'baseUrl' || key === 'roleEmail' ? 'default' : 'secret',
    })),
  };
  if (serveOnly) {
    localEnvironmentPath = path.join(
      resultsDir,
      'local.postman_environment.json',
    );
    fs.writeFileSync(
      localEnvironmentPath,
      JSON.stringify(environment, null, 2) + '\n',
      { mode: 0o600 },
    );
    console.log(
      `Disposable API listening at ${baseUrl}. Import postman/results/local.postman_environment.json, run the entire collection once, then stop this command. This ignored file contains temporary credentials; do not share it.`,
    );
    await once(process, 'SIGINT');
    return;
  }
  console.log(
    `Executing ${manifest.scenarios.length} collection requests against disposable API...`,
  );
  const summary = await new Promise((resolve, reject) =>
    require('newman').run(
      {
        collection: require(
          path.join(output, 'travel-api.postman_collection.json'),
        ),
        environment,
        workingDir: backend,
        iterationCount: 1,
        timeoutRequest: 15000,
        reporters: [],
      },
      (error, result) => (error ? reject(error) : resolve(result)),
    ),
  );
  const executions = summary.run.executions.map((e) => {
    const scenario = manifest.scenarios.find(
      (s) => s.id === e.item.id || s.name === e.item.name,
    );
    const scriptErrors = summary.run.failures
      .filter(
        (f) =>
          (f.source?.id === e.item.id || f.source?.name === e.item.name) &&
          f.error?.name !== 'AssertionError',
      )
      .map((f) => f.error?.name);
    return {
      name: e.item.name,
      route: scenario?.route,
      expectedStatus: scenario?.expectedStatus,
      actualStatus: e.response?.code || null,
      assertions: e.assertions?.length || 0,
      failedAssertions: (e.assertions || [])
        .filter((a) => a.error)
        .map((a) => a.assertion),
      scriptErrors,
      requestError: !!e.requestError,
    };
  });
  // Never write Newman's raw report: it contains request passwords and session cookies.
  const safe = {
    timestamp: new Date().toISOString(),
    commit: manifest.commit,
    stats: summary.run.stats,
    failures: summary.run.failures.map((f) => ({
      name: f.error?.name,
      test: f.error?.test,
      source: f.source?.name,
    })),
    executions,
  };
  fs.writeFileSync(
    path.join(resultsDir, 'newman-summary.json'),
    JSON.stringify(safe, null, 2) + '\n',
  );
  const passedRoutes = new Set(
    executions
      .filter(
        (e) =>
          e.expectedStatus < 400 &&
          e.actualStatus === e.expectedStatus &&
          !e.failedAssertions.length &&
          !e.scriptErrors.length &&
          !e.requestError,
      )
      .map((e) => e.route),
  );
  console.log(
    `Newman: ${executions.length} requests, ${summary.run.stats.assertions.total} assertions, ${safe.failures.length} failures; ${passedRoutes.size}/${manifest.routes.length} routes with passing checks.`,
  );
  for (const failure of safe.failures.slice(0, 15))
    console.error(`${failure.source}: ${failure.test || failure.name}`);
  if (
    safe.failures.length ||
    executions.length !== manifest.scenarios.length ||
    passedRoutes.size !== manifest.routes.length
  )
    process.exitCode = 1;
}
run()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(close);
