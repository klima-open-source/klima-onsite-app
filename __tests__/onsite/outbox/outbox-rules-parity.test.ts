/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';

// The native suite (`test-support/outbox-rules.ts`) is a port of the web's
// `outbox.test.ts`. A rule added on the web and not ported would leave the
// phone's store unproven for exactly the promise that rule makes: this fails
// the day that happens, naming the rule.

const ROOT = path.resolve(__dirname, '../../..');
const WEB_SUITE = path.join(ROOT, 'web/app/features/reports/outbox.test.ts');
const PORTED_SUITE = path.join(ROOT, 'test-support/outbox-rules.ts');

/** Rules that are about no store, so they are not ported: they run once, on the web. */
const NOT_PORTED: readonly string[] = [
  // Pure helpers (`retryEntry`, `skippedNotices`, `noteCapture`).
  'retrying a rejected report queues it again',
  'lists the reports that lost a file and were not yet acknowledged',
  'a skipped file is named by its moment and day',
  'stops listing a report once the resident dismissed it',
  'starts the half hour over and asks for a new review',
  'puts a posted report back in the queue when a capture reaches it late',
  // The browser gateway's time limits: the native gateway's are T2.4.
  'keeps a report whose first request timed out, and sends it on the next run',
  'keeps a file whose upload timed out, and uploads it on the next run',
  'posts a report whose review timed out, and reviews it again next time it is asked',
  'keeps a report whose post timed out, and posts it on the next run',
  // What IndexedDB can store (`fileStorageOf`): the phone keeps files on disk.
  'keeps files when both probe writes went through',
  'reads text kept and a file refused for another reason as a browser that keeps no files',
  'reads a phone out of space as full, never as a browser without files',
  'reads storage that refuses even a bit of text as full or failing',
];

/** The titles of the `it(...)` cases in a suite file. */
function ruleNames(file: string): string[] {
  const source = fs.readFileSync(file, 'utf8');
  return [...source.matchAll(/\bit\(\s*(['"`])(.*?)\1/gs)].map(m => m[2]);
}

describe('the native contract suite against the web’s', () => {
  const web = ruleNames(WEB_SUITE);
  const ported = ruleNames(PORTED_SUITE);

  it('finds the rules in both files', () => {
    expect(web.length).toBeGreaterThan(40);
    expect(ported.length).toBeGreaterThan(30);
  });

  it('ports every rule of the web suite, except the ones listed as not about a store', () => {
    const missing = web.filter(
      name => !ported.includes(name) && !NOT_PORTED.includes(name),
    );
    expect(missing).toEqual([]);
  });

  it('keeps the list of unported rules honest: each one still exists on the web and is not ported after all', () => {
    expect(NOT_PORTED.filter(name => !web.includes(name))).toEqual([]);
    expect(NOT_PORTED.filter(name => ported.includes(name))).toEqual([]);
  });
});
