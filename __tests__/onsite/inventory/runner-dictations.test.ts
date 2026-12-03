/**
 * @jest-environment node
 */
import fs from 'fs';
import { createOnsiteApi } from '../../../src/onsite/net/api';
import { createDictationQueue } from '../../../src/onsite/inventory/dictation-queue';
import { createFramesQueue } from '../../../src/onsite/photo-day/frames-queue';
import { createSqliteLease } from '../../../src/onsite/outbox/lease';
import { createOnsiteRunner } from '../../../src/onsite/outbox/runner';
import type { OutboxDb } from '../../../src/onsite/outbox/runner';
import {
  fakeSession,
  installReactNativeFormData,
  KLIMA_URL,
} from '../../../test-support/klima-server';
import { OWNER } from '../../../test-support/outbox-rules';
import { newPhone, pathOf } from '../../../test-support/sqlite-phone';
import type { Phone } from '../../../test-support/sqlite-phone';

// The spoken inventory rides the outbox's run: the same person, the same token, the same lease. A recording made by one
// person is never sent under another's session — the phone is shared — and what was said is never dropped.

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));
installReactNativeFormData();

const BETO = 'beto';

interface DictationCall {
  path: string;
  sub: string | null;
  id: string | null;
  file: string | null;
}

/** The server as far as dictations go: the person from the bearer token, the file read from where the phone said. */
function fakeDictationServer(answer: () => Response = () => new Response(null, { status: 204 })) {
  const calls: DictationCall[] = [];
  const fetchImpl = async (input: unknown, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const token = new Headers(init.headers).get('authorization')?.replace(/^Bearer /, '');
    const claims = token
      ? (JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { sub: string })
      : null;
    if (/^\/api\/reports/.test(url.pathname)) return new Response(null, { status: 204 });
    const parts = (init.body as { getParts(): Array<{ fieldName: string; string?: string; uri?: string }> }).getParts();
    const call: DictationCall = {
      path: url.pathname,
      sub: claims?.sub ?? null,
      id: parts.find(part => part.fieldName === 'id')?.string ?? null,
      file: parts.find(part => part.fieldName === 'file')?.uri ?? null,
    };
    calls.push(call);
    if (call.file && !fs.existsSync(pathOf(call.file))) throw new Error('no file on disk');
    return answer();
  };
  return { fetch: fetchImpl as unknown as typeof fetch, calls };
}

/** A recording as the screen queues it: the file in the outbox's folder, then the row. */
async function queueDictation(phone: Phone, owner: string, id: string): Promise<void> {
  const { relPath, size } = await phone.files.saveFrom(phone.captureFile(id, `audio ${id}`), id, 'm4a');
  createDictationQueue(phone.db).forOwner(owner).enqueue({
    id,
    ownerId: owner,
    spokenAt: '2026-12-03T12:00:00.000Z',
    relPath,
    mime: 'audio/mp4',
    size,
  });
}

function runtime(phone: Phone, session = fakeSession(OWNER), server = fakeDictationServer()) {
  const lease = createSqliteLease(phone.db);
  const runner = createOnsiteRunner({
    open: (): OutboxDb => ({
      store: phone.unbound,
      lease,
      files: phone.files,
      frames: createFramesQueue(phone.db),
      dictations: createDictationQueue(phone.db),
    }),
    api: createOnsiteApi({ baseUrl: KLIMA_URL, tokens: session.tokens, fetchImpl: server.fetch }),
    tokens: session.tokens,
    ownerId: session.owner,
    isConnected: async () => true,
    filesReadable: () => true,
    today: () => '2026-12-03',
    holder: 'app:one',
  });
  return { runner, session, server };
}

const waiting = (phone: Phone, owner: string) =>
  createDictationQueue(phone.db).forOwner(owner).pending(10).map(item => item.id);

describe('the spoken inventory in a run of the outbox', () => {
  it('goes out as the person who said it, once, and the audio leaves the phone', async () => {
    const phone = newPhone();
    await queueDictation(phone, OWNER, 'd1');
    const app = runtime(phone);

    const outcome = await app.runner.run();

    expect(app.server.calls).toEqual([
      { path: '/api/inventory/dictations', sub: OWNER, id: 'd1', file: expect.stringContaining('d1.m4a') },
    ]);
    expect(waiting(phone, OWNER)).toEqual([]);
    expect(fs.existsSync(pathOf(phone.files.uriOf('onsite/media/d1.m4a')))).toBe(false);
    expect(outcome.error).toBeNull();
  });

  it('never sends the recording of one person under another’s session, and sends only the signed-in person’s', async () => {
    const phone = newPhone();
    await queueDictation(phone, OWNER, 'ana-audio');
    await queueDictation(phone, BETO, 'beto-audio');
    const app = runtime(phone, fakeSession(BETO));

    await app.runner.run();

    expect(app.server.calls.map(call => [call.id, call.sub])).toEqual([['beto-audio', BETO]]);
    expect(waiting(phone, OWNER)).toEqual(['ana-audio']);
    expect(fs.existsSync(pathOf(phone.files.uriOf('onsite/media/ana-audio.m4a')))).toBe(true);
  });

  it('when the keychain holds someone else’s token the recording waits: nothing is sent', async () => {
    const phone = newPhone();
    await queueDictation(phone, OWNER, 'd1');
    const session = fakeSession(OWNER);
    session.holdTokenOf(BETO);
    const app = runtime(phone, session);

    await app.runner.run();

    expect(app.server.calls).toEqual([]);
    expect(waiting(phone, OWNER)).toEqual(['d1']);
  });

  it('a server that cannot read it now keeps the recording, and the run asks to be tried again', async () => {
    const phone = newPhone();
    await queueDictation(phone, OWNER, 'd1');
    const app = runtime(phone, fakeSession(OWNER), fakeDictationServer(() => new Response('{}', { status: 500 })));

    const outcome = await app.runner.run();

    expect(waiting(phone, OWNER)).toEqual(['d1']);
    expect(fs.existsSync(pathOf(phone.files.uriOf('onsite/media/d1.m4a')))).toBe(true);
    expect(outcome.error).not.toBeNull();
  });

  it('the same recording sent again after a lost answer is the same dictation: the id is the one the phone made', async () => {
    const phone = newPhone();
    await queueDictation(phone, OWNER, 'd1');
    let answers = 0;
    const server = fakeDictationServer(() => (answers++ === 0 ? new Response('{}', { status: 500 }) : new Response(null, { status: 204 })));
    const app = runtime(phone, fakeSession(OWNER), server);

    await app.runner.run();
    await app.runner.run();

    expect(server.calls.map(call => call.id)).toEqual(['d1', 'd1']);
    expect(waiting(phone, OWNER)).toEqual([]);
  });

  it('a recording that vanished from the disk is retried, never refused: it is the phone’s doing', async () => {
    const phone = newPhone();
    await queueDictation(phone, OWNER, 'd1');
    fs.unlinkSync(pathOf(phone.files.uriOf('onsite/media/d1.m4a')));
    const app = runtime(phone);

    await app.runner.run();

    expect(app.server.calls).toEqual([]);
    expect(waiting(phone, OWNER)).toEqual(['d1']);
  });
});
