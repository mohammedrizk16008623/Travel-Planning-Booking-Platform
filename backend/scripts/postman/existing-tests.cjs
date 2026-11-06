'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const backend = path.resolve(__dirname, '../..');
const coverage = path.join(backend, 'coverage');
fs.mkdirSync(coverage, { recursive: true });
fs.writeFileSync(path.join(coverage, 'http-observations.jsonl'), '');
for (const [name, config] of [
  ['unit', []],
  ['e2e', ['--config', './test/jest-e2e.json']],
]) {
  const child = spawnSync(
    process.execPath,
    [
      '--experimental-vm-modules',
      'node_modules/jest/bin/jest.js',
      ...config,
      '--runInBand',
      '--json',
      `--outputFile=coverage/jest-${name}.json`,
      '--setupFilesAfterEnv',
      path.join(__dirname, 'record-http.cjs'),
    ],
    { cwd: backend, stdio: 'inherit' },
  );
  if (child.status !== 0) process.exitCode = 1;
}
