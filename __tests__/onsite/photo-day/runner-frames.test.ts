/**
 * @jest-environment node
 */
import fs from 'fs';
import { PhotoFraming } from '~/features/fotograma/types';
import { createOnsiteApi } from '../../../src/onsite/net/api';
import type { TokenSource } from '../../../src/onsite/net/api';
import { createSqliteLease } from '../../../src/onsite/outbox/lease';
import { createOnsiteRunner } from '../../../src/onsite/outbox/runner';
import type { OutboxDb } from '../../../src/onsite/outbox/runner';
import { createFramesQueue } from '../../../src/onsite/photo-day/frames-queue';
import {
  fakeSession,
  installReactNativeFormData,
  KLIMA_URL,
  tokenOf,
} from '../../../test-support/klima-server';
import { OWNER } from '../../../test-support/outbox-rules';
import { newPhone, pathOf } from '../../../test-support/sqlite-phone';
import type { Phone } from '../../../test-support/sqlite-phone';

// The photos of the day ride the outbox's run: the same person, the same token, the same lease. A frame queued by
// one person is never sent under another's session — the phone is shared.

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));
installReactNativeFormData();

const BETO = 'beto';
const POINT = '30000000-0000-4000-8000-000000000001';

interface FrameCall {
  path: string;
  sub: string | null;
  frameId: string | null;
  file: string | null;
}

/** The server as far as frames go: the person from the bearer token, and the file read from where the phone said. */
function fakeFrameServer() {
  const calls: FrameCall[] = [];
  const stored = new Set<string>();
  const fetchImpl = async (input: unknown, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const token = new Headers(init.headers).get('authorization')?.replace(/^Bearer /, '');
    const claims = token
      ? (JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { sub: string })
      : null;
    if (/^\/api\/reports/.test(url.pathname)) return new Response(null, { status: 204 });
    const parts = (init.body as { getParts(): Array<{ fieldName: string; string?: string; uri?: string }> }).getParts();
    const call: FrameCall = {
      path: url.pathname,
      sub: claims?.sub ?? null,
      frameId: parts.find(part => part.fieldName === 'id')?.string ?? null,
      file: parts.find(part => part.fieldName === 'file')?.uri ?? null,
    };
    calls.push(call);
    if (call.file && !fs.existsSync(pathOf(call.file))) throw new Error('no file on disk');
    if (call.frameId) stored.add(call.frameId);
    return new Response(null, { status: 204 });
  };
  return { fetch: fetchImpl as unknown as typeof fetch, calls, stored };
}

/** A frame as the capture screen queues it: the file in the outbox's folder, then the row. */
async function queueFrame(phone: Phone, owner: string, id: string): Promise<void> {
  const { relPath, size } = await phone.files.saveFrom(
    phone.captureFile(id, `photo ${id}`),
    id,
    'jpg',
  );
  createFramesQueue(phone.db).forOwner(owner).enqueue({
    id,
    ownerId: owner,
    projectId: 'obra',
    pointId: POINT,
    framing: PhotoFraming.SAME,
    capturedAt: '2026-12-03T12:00:00.000Z',
    capturedOn: '2026-12-03',
    useAsReference: false,
    relPath,
    mime: 'image/jpeg',
    size,
  });
}

/**
 * A session as the app has it now: the phone's own account is an account of a PERSON. `accountOf` is whose token the
 * Keychain holds (the `sub`), `person` who the app says is signed in; `ownerOf(sub)` is the person an account holds.
 */
function personSession(person: string, account: string, holders: Record<string, string>) {
  let held = account;
  let epoch = 0;
  const tokens: TokenSource = {
    accessToken: async () => tokenOf(held, 1),
    refresh: async () => tokenOf(held, 2),
    epoch: () => epoch,
    ownerOf: sub => holders[sub] ?? sub,
  };
  return {
    tokens,
    owner: () => person,
    hold(account: string) {
      held = account;
    },
    signIn() {
      epoch += 1;
    },
  };
}

function runtime(phone: Phone, session: Pick<ReturnType<typeof fakeSession>, 'tokens' | 'owner'> = fakeSession(OWNER), server = fakeFrameServer()) {
  const lease = createSqliteLease(phone.db);
  const runner = createOnsiteRunner({
    open: (): OutboxDb => ({
      store: phone.unbound,
      lease,
      files: phone.files,
      frames: createFramesQueue(phone.db),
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
  createFramesQueue(phone.db).forOwner(owner).pending(10).map(frame => frame.id);

describe('the photos of the day in a run of the outbox', () => {
  it('goes out as the person it was taken for, once, and the file leaves the phone', async () => {
    const phone = newPhone();
    await queueFrame(phone, OWNER, 'f1');
    const app = runtime(phone);

    await app.runner.run();

    expect(app.server.calls).toEqual([
      { path: `/api/photo-points/${POINT}/frames`, sub: OWNER, frameId: 'f1', file: expect.stringContaining('f1.jpg') },
    ]);
    expect(waiting(phone, OWNER)).toEqual([]);
    expect(fs.existsSync(pathOf(phone.files.uriOf('onsite/media/f1.jpg')))).toBe(false);
  });

  it('never sends the frame of one person under another’s session, and sends only the signed-in person’s', async () => {
    const phone = newPhone();
    await queueFrame(phone, OWNER, 'ana-frame');
    await queueFrame(phone, BETO, 'beto-frame');
    const app = runtime(phone, fakeSession(BETO));

    await app.runner.run();

    expect(app.server.calls.map(call => [call.frameId, call.sub])).toEqual([['beto-frame', BETO]]);
    expect(waiting(phone, OWNER)).toEqual(['ana-frame']);
    expect(fs.existsSync(pathOf(phone.files.uriOf('onsite/media/ana-frame.jpg')))).toBe(true);
  });

  it('when the keychain holds someone else’s token the frame waits: nothing is sent', async () => {
    const phone = newPhone();
    await queueFrame(phone, OWNER, 'f1');
    const session = fakeSession(OWNER);
    session.holdTokenOf(BETO);
    const app = runtime(phone, session);

    await app.runner.run();

    expect(app.server.calls).toEqual([]);
    expect(waiting(phone, OWNER)).toEqual(['f1']);
    expect(tokenOf(BETO)).toBeTruthy();
  });

  it('a person who signs in after it never sends it: it waits for its own person', async () => {
    const phone = newPhone();
    await queueFrame(phone, OWNER, 'f1');
    const session = fakeSession(OWNER);
    session.signOut();
    session.signIn(BETO);
    const app = runtime(phone, session);

    await app.runner.run();
    expect(app.server.calls).toEqual([]);

    session.signOut();
    session.signIn(OWNER);
    await app.runner.run();
    expect(app.server.calls.map(call => call.sub)).toEqual([OWNER]);
  });

  describe('keyed by the person, not the account', () => {
    const PERSON_P = 'persona-p';
    const PERSON_Q = 'persona-q';
    const HOLDERS = { 'cuenta-p-1': PERSON_P, 'cuenta-p-2': PERSON_P, 'cuenta-q-1': PERSON_Q };

    it('a frame of person P goes out with the token of ANY account P holds, a new phone\'s included', async () => {
      const phone = newPhone();
      await queueFrame(phone, PERSON_P, 'f1');
      const app = runtime(phone, personSession(PERSON_P, 'cuenta-p-2', HOLDERS));

      await app.runner.run();

      expect(app.server.calls.map(call => [call.frameId, call.sub])).toEqual([['f1', 'cuenta-p-2']]);
      expect(waiting(phone, PERSON_P)).toEqual([]);
    });

    it('never goes out under another person\'s account, even while P is the one signed in', async () => {
      const phone = newPhone();
      await queueFrame(phone, PERSON_P, 'f1');
      const session = personSession(PERSON_P, 'cuenta-p-1', HOLDERS);
      session.hold('cuenta-q-1');
      const app = runtime(phone, session);

      await app.runner.run();

      expect(app.server.calls).toEqual([]);
      expect(waiting(phone, PERSON_P)).toEqual(['f1']);
    });

    it('with Q in session on the same phone, P\'s frame waits and Q\'s goes out under Q', async () => {
      const phone = newPhone();
      await queueFrame(phone, PERSON_P, 'frame-p');
      await queueFrame(phone, PERSON_Q, 'frame-q');
      const app = runtime(phone, personSession(PERSON_Q, 'cuenta-q-1', HOLDERS));

      await app.runner.run();

      expect(app.server.calls.map(call => [call.frameId, call.sub])).toEqual([['frame-q', 'cuenta-q-1']]);
      expect(waiting(phone, PERSON_P)).toEqual(['frame-p']);
    });

    it('what the phone\'s account kept before the server said its person is adopted once, and goes out as hers', async () => {
      const phone = newPhone();
      await queueFrame(phone, 'cuenta-p-1', 'f1');
      const queue = createFramesQueue(phone.db);

      expect(queue.adoptOwner('cuenta-p-1', PERSON_P)).toBe(1);
      expect(queue.adoptOwner('cuenta-p-1', PERSON_P)).toBe(0);
      const app = runtime(phone, personSession(PERSON_P, 'cuenta-p-2', HOLDERS));
      await app.runner.run();

      expect(app.server.calls.map(call => call.frameId)).toEqual(['f1']);
      expect(waiting(phone, 'cuenta-p-1')).toEqual([]);
    });
  });
});
