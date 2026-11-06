'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const { once } = require('node:events');
const { discover, output } = require('./routes.cjs');
const collection = require(
  path.join(output, 'travel-api.postman_collection.json'),
);
const manifest = require(path.join(output, 'route-manifest.json'));
function flatten(items) {
  return items.flatMap((i) => (i.item ? flatten(i.item) : [i]));
}
async function validate() {
  const items = flatten(collection.item);
  assert.equal(
    collection.info.schema,
    'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  );
  assert.deepEqual(
    manifest.routes,
    discover().routes,
    'Regenerate stale route metadata',
  );
  assert.deepEqual(
    manifest.dtos,
    discover().dtos,
    'Regenerate stale DTO metadata',
  );
  assert.equal(items.length, manifest.scenarios.length);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  for (const event of collection.event || [])
    new vm.Script(event.script.exec.join('\n'));
  for (const item of items) {
    assert.equal(item.protocolProfileBehavior.disableCookies, true);
    assert.ok(item.request.url.raw.startsWith('{{baseUrl}}'));
    for (const event of item.event || [])
      new vm.Script(event.script.exec.join('\n'), { filename: item.name });
    assert.ok(
      item.event.some(
        (e) =>
          e.listen === 'test' &&
          e.script.exec.some((line) => line.includes('to.have.status')),
      ),
    );
  }
  for (const route of manifest.routes)
    assert.ok(
      manifest.scenarios.some(
        (s) => s.route === route.key && s.expectedStatus < 400,
      ),
      `No success scenario for ${route.key}`,
    );
  // Exercise the actual Newman runtime: an ordinary server must receive no mutations.
  let calls = [];
  const server = http.createServer((req, res) => {
    calls.push(req.method + ' ' + req.url);
    res.end('Hello World!');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const probe = {
      ...collection,
      item: [
        collection.item[0],
        {
          name: 'Guard probe',
          item: [
            {
              ...items.find((i) => i.request.method === 'POST'),
              name: 'Must never send a mutation',
            },
          ],
        },
      ],
    };
    const run = (values) =>
      new Promise((resolve, reject) =>
        require('newman').run(
          {
            collection: probe,
            environment: { values },
            reporters: [],
            timeoutRequest: 2000,
          },
          (error, result) => (error ? reject(error) : resolve(result)),
        ),
      );
    const url = `http://127.0.0.1:${server.address().port}`;
    await run([
      { key: 'baseUrl', value: url },
      { key: 'sandboxKey', value: 'incorrect-handshake' },
    ]);
    assert.deepEqual(
      calls,
      ['GET /'],
      'Handshake rejection must prevent all subsequent requests',
    );
    calls = [];
    await run([{ key: 'baseUrl', value: url }]);
    assert.deepEqual(calls, [], 'Blank safe template must send no requests');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  console.log(
    `Validated ${items.length} requests, script syntax, route coverage and fail-closed Newman sandbox guards.`,
  );
}
validate().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
