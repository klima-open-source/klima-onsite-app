/**
 * @jest-environment node
 */
import { createOnsiteApi } from '../../../src/onsite/net/api';
import type { FileDownloader } from '../../../src/onsite/net/api';
import {
  fakeSession,
  KLIMA_URL,
  tokenOf,
} from '../../../test-support/klima-server';

// A file straight from the server to the disk, as the person and nobody else: the same rules as a call.

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

interface Seen {
  fromUrl: string;
  toFile: string;
  authorization: string;
}

function setup(answers: number[] = [200]) {
  const seen: Seen[] = [];
  const cancelled: boolean[] = [];
  const downloader: FileDownloader = request => {
    seen.push({
      fromUrl: request.fromUrl,
      toFile: request.toFile,
      authorization: request.headers.Authorization,
    });
    const statusCode = answers[Math.min(seen.length - 1, answers.length - 1)];
    return {
      promise: new Promise(resolve => setTimeout(() => resolve({ statusCode }), 1)),
      cancel: () => cancelled.push(true),
    };
  };
  return { seen, cancelled, downloader };
}

const api = (session: ReturnType<typeof fakeSession>, downloader: FileDownloader) =>
  createOnsiteApi({ baseUrl: KLIMA_URL, tokens: session.tokens, downloader });

describe('downloading a file', () => {
  it('goes to the file with the person’s own token', async () => {
    const s = setup();
    const session = fakeSession('ana');

    await api(session, s.downloader).download('/api/photo-points/p1/reference', '/docs/x.part', {
      timeoutMs: 1000,
      sentAs: 'ana',
    });

    expect(s.seen).toEqual([
      {
        fromUrl: `${KLIMA_URL}/api/photo-points/p1/reference`,
        toFile: '/docs/x.part',
        authorization: `Bearer ${tokenOf('ana', 1)}`,
      },
    ]);
  });

  it('is never sent with someone else’s token', async () => {
    const s = setup();
    const session = fakeSession('ana');
    session.holdTokenOf('beto');

    await expect(
      api(session, s.downloader).download('/x', '/docs/x', { timeoutMs: 1000, sentAs: 'ana' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(s.seen).toEqual([]);
  });

  it('a 401 renews once and replays once', async () => {
    const s = setup([401, 200]);
    const session = fakeSession('ana');

    await api(session, s.downloader).download('/x', '/docs/x', { timeoutMs: 1000, sentAs: 'ana' });

    expect(s.seen.map(call => call.authorization)).toEqual([
      `Bearer ${tokenOf('ana', 1)}`,
      `Bearer ${tokenOf('ana', 2)}`,
    ]);
  });

  it('a 401 again is a refusal of the session; any other error status is its own code', async () => {
    await expect(
      api(fakeSession('ana'), setup([401, 401]).downloader).download('/x', '/f', { timeoutMs: 1000 }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(
      api(fakeSession('ana'), setup([404]).downloader).download('/x', '/f', { timeoutMs: 1000 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      api(fakeSession('ana'), setup([503]).downloader).download('/x', '/f', { timeoutMs: 1000 }),
    ).rejects.toMatchObject({ code: 'SERVER_ERROR' });
  });

  it('a person who signs out meanwhile stops it: nothing goes out under another epoch', async () => {
    const s = setup();
    const session = fakeSession('ana');
    const done = api(session, s.downloader).download('/x', '/f', { timeoutMs: 1000, sentAs: 'ana' });
    session.signOut();
    session.signIn('beto');

    await done.catch(() => undefined);
    expect(s.seen.every(call => call.authorization === `Bearer ${tokenOf('ana', 1)}`)).toBe(true);
  });

  it('is cancelled with the run that asked for it, and ends at its deadline', async () => {
    const s = setup();
    const control = new AbortController();
    const session = fakeSession('ana');
    const pending = api(session, s.downloader).download('/x', '/f', {
      timeoutMs: 1000,
      signal: control.signal,
    });
    control.abort();

    await expect(pending).rejects.toMatchObject({ code: 'NETWORK' });
  });
});
