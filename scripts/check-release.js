#!/usr/bin/env node
/**
 * The step before any release build: the authorization text a person accepts to activate her account must be complete
 * (`src/onsite/account/consent.ts`). It runs the release gate of `consent.test.ts` with `KLIMA_REQUIRE_CONSENT=1` and
 * exits non-zero, naming what legal has not given (`{CORREO_DATOS}`, `{URL_POLITICA}`), until it is. It is NOT part of
 * `npm run verify`: that stays green while legal has not answered, and «Primera vez» stays closed on purpose.
 */
const { spawnSync } = require('child_process');
const path = require('path');

const root = path.resolve(__dirname, '..');
const run = spawnSync(
  process.execPath,
  [
    path.join(root, 'node_modules', 'jest', 'bin', 'jest.js'),
    '--runTestsByPath',
    '__tests__/onsite/account/consent.test.ts',
    '-t',
    'release: the authorization text is complete',
  ],
  {
    cwd: root,
    env: { ...process.env, KLIMA_REQUIRE_CONSENT: '1' },
    encoding: 'utf8',
  },
);

const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
if (run.status === 0) {
  console.log('check:release: the authorization text is complete.');
  process.exit(0);
}
const named = output.match(/The authorization text cannot be enabled:[^\n]*/);
console.error(
  named
    ? `check:release: ${named[0]}`
    : `check:release: the release gate failed.\n${output}`,
);
process.exit(run.status === null ? 1 : run.status);
