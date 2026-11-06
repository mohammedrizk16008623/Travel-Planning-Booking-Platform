'use strict';
// Optional Jest hook: records requests actually executed by existing Supertest suites.
const fs = require('node:fs');
const path = require('node:path');
const Test = require('supertest/lib/test');
const original = Test.prototype.end;
Test.prototype.end = function (callback) {
  if (typeof callback !== 'function') return original.call(this, callback);
  return original.call(this, (error, response) => {
    if (response)
      fs.appendFileSync(
        path.resolve(__dirname, '../../coverage/http-observations.jsonl'),
        JSON.stringify({
          method: this.method,
          path: new URL(this.url).pathname,
          status: response.status,
          passed: !error,
          suite: expect
            .getState()
            .testPath.replaceAll('\\', '/')
            .split('/backend/')
            .pop(),
        }) + '\n',
      );
    callback(error, response);
  });
};
