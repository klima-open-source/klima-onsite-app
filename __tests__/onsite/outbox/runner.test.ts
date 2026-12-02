/**
 * @jest-environment node
 */
import { logger } from '~/core/logger';
import type { OutboxEntry, OutboxMedia } from '~/features/reports/outbox';
import {
  noteCapture,
  SkipReason,
  SyncStage,
} from '~/features/reports/outbox';
import { MediaKind } from '~/features/reports/types';
import { createOnsiteApi } from '../../../src/onsite/net/api';
import {
  createSqliteLease,
  OUTBOX_LEASE_TTL_MS,
} from '../../../src/onsite/outbox/lease';
import type { RunStatement } from '../../../src/onsite/outbox/sql';
import {
  createOnsiteRunner,
  LEASE_RENEW_EVERY_MS,
  RUN_CEILING_MS,
  RunSkip,
  SESSION_CHECK_EVERY_MS,
} from '../../../src/onsite/outbox/runner';
import { FILE_PROBE_DEADLINE_MS } from '../../../src/onsite/outbox/files';
import type {
  OutboxDb,
  RunOutcome,
} from '../../../src/onsite/outbox/runner';
import type { SqliteOutboxStore } from '../../../src/onsite/outbox/sqlite-store';
import {
  fakeKlimaServer,
  fakeSession,
  KLIMA_URL,
  never,
  refused,
  Step,
  installReactNativeFormData,
} from '../../../test-support/klima-server';
import type {
  FakeSession,
  Handler,
  KlimaServer,
} from '../../../test-support/klima-server';
import { nodeFileSystem } from '../../../test-support/node-files';
import { entry, OWNER } from '../../../test-support/outbox-rules';
import { newPhone } from '../../../test-support/sqlite-phone';
import type { Phone } from '../../../test-support/sqlite-phone';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

installReactNativeFormData();

const NOW = new Date('2026-12-01T15:00:00.000Z');
const TODAY = '2026-12-01';
const BETO = 'beto';

const voiceNote = (id: string): OutboxMedia => ({
  id,
  kind: MediaKind.AUDIO,
  mime: 'audio/mp4',
  uploaded: false,
});
const photo = (id: string): OutboxMedia => ({
  id,
  kind: MediaKind.PHOTO,
  mime: 'image/jpeg',
  uploaded: false,
});

/** A capture as the screen saves it: the file first, then the entry. */
async function capture(
  phone: Phone,
  reportId: string,
  media: OutboxMedia,
  owner = OWNER,
): Promise<void> {
  const view = phone.as(owner);
  await view.saveFile(
    media.id,
    reportId,
    phone.captureFile(media.id, `bytes of ${media.id}`),
    media.mime,
  );
  await view.update(reportId, item => {
    item.media.push(media);
    noteCapture(item, NOW);
  });
}

/** A finished report with something said, a voice note and a photo: every step runs. */
async function seedFullReport(phone: Phone, id = 'r1'): Promise<void> {
  await phone.store.save(
    entry(id, '2026-12-01T12:00:00.000Z', {
      residentText: 'Hoy éramos 4.',
      needsReview: true,
      review: null,
      capturing: false,
    }),
  );
  await capture(phone, id, voiceNote(`${id}-m1`));
  await capture(phone, id, photo(`${id}-m2`));
  await phone.store.update(id, item => {
    item.capturing = false;
  });
}

/** A finished report with nothing attached, of `owner`. */
async function seedPlainReport(
  phone: Phone,
  id: string,
  capturedAt: string,
  owner = OWNER,
): Promise<void> {
  await phone.as(owner).save(entry(id, capturedAt, { ownerId: owner }));
}

/** Every row of the outbox, exactly as stored. */
function rows(phone: Phone): unknown[] {
  return phone.db.execute(
    'SELECT report_id, owner_id, stage, entry_json FROM outbox_entries ORDER BY report_id',
  ).rows;
}

async function stored(phone: Phone, id: string, owner = OWNER) {
  return (await phone.as(owner).list()).find(
    (item: OutboxEntry) => item.submission.id === id,
  );
}

interface RuntimeOptions {
  holder?: string;
  session?: FakeSession;
  server?: KlimaServer;
  clock?: () => number;
  connected?: boolean | null;
  filesReadable?: boolean;
  open?: () => OutboxDb;
}

/** One runtime of the app on `phone`: its own lease holder, the real client and gateway. */
function runtime(phone: Phone, options: RuntimeOptions = {}) {
  const session = options.session ?? fakeSession(OWNER);
  const server = options.server ?? fakeKlimaServer();
  const lease = createSqliteLease(phone.db, options.clock ?? Date.now);
  const net = { connected: options.connected ?? true };
  const open = jest.fn(
    options.open ??
      ((): OutboxDb => ({ store: phone.unbound, lease, files: phone.files })),
  );
  const sending: boolean[] = [];
  const ended: RunOutcome[] = [];
  const runner = createOnsiteRunner({
    open,
    api: createOnsiteApi({
      baseUrl: KLIMA_URL,
      tokens: session.tokens,
      fetchImpl: server.fetch,
    }),
    tokens: session.tokens,
    ownerId: session.owner,
    isConnected: async () => net.connected,
    filesReadable: () => options.filesReadable ?? true,
    today: () => TODAY,
    now: () => NOW,
    holder: options.holder ?? 'app:one',
    events: {
      sending: value => sending.push(value),
      ended: outcome => ended.push(outcome),
    },
  });
  return { runner, session, server, lease, net, open, sending, ended };
}

/** Lets pending promises and I/O settle until `done()` (fake timers leave these alone). */
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !done(); i += 1) {
    await new Promise(resolve => setImmediate(resolve));
  }
  if (!done()) throw new Error('never happened');
}

/** A call that waits until `open()`, then does what the server does. */
function gate(status = 204) {
  let open: () => void = () => undefined;
  const opened = new Promise<void>(resolve => {
    open = resolve;
  });
  const handler: Handler = async (_call, apply) => {
    await opened;
    apply();
    return new Response(null, { status });
  };
  return { handler, open: () => open() };
}

const steps = (server: KlimaServer) =>
  server.calls.map(call =>
    call.mediaId ? `${call.step}:${call.mediaId}` : call.step,
  );

function startFakeClock(): void {
  // Timers and the clock are fake; promise jobs and I/O are not.
  jest.useFakeTimers({
    now: NOW,
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
}

afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
});

describe('a run of the outbox on the phone', () => {
  it('sends the report, its files, its review and its post, once, under its author, and gives the lease back', async () => {
    const phone = newPhone();
    await seedFullReport(phone);
    const one = runtime(phone);

    const outcome = await one.runner.run();

    expect(outcome).toMatchObject({
      ownerId: OWNER,
      skipped: null,
      error: null,
      result: { sent: 1, stoppedBy: null },
    });
    expect(steps(one.server)).toEqual([
      'submit',
      'upload:r1-m1',
      'upload:r1-m2',
      'review',
      'publish',
    ]);
    expect(one.server.calls.every(call => call.sub === OWNER)).toBe(true);
    expect((await stored(phone, 'r1'))?.stage).toBe(SyncStage.DONE);
    expect(one.lease.holds('app:one')).toBe(false);
    expect(one.sending).toEqual([true, false]);
  });

  it('a listener that throws never breaks a run: it sends, and the lease goes back', async () => {
    startFakeClock();
    const phone = newPhone();
    await seedPlainReport(phone, 'r1', '2026-12-01T12:00:00.000Z');
    const server = fakeKlimaServer();
    const session = fakeSession(OWNER);
    const lease = createSqliteLease(phone.db);
    const runner = createOnsiteRunner({
      open: () => ({ store: phone.unbound, lease, files: phone.files }),
      api: createOnsiteApi({
        baseUrl: KLIMA_URL,
        tokens: session.tokens,
        fetchImpl: server.fetch,
      }),
      tokens: session.tokens,
      ownerId: session.owner,
      isConnected: async () => true,
      filesReadable: () => true,
      today: () => TODAY,
      holder: 'app:one',
      events: {
        sending: () => {
          throw new Error('a broken screen');
        },
        ended: () => {
          throw new Error('a broken report');
        },
      },
    });

    const outcome = await runner.run();

    expect(outcome.result?.sent).toBe(1);
    expect(lease.holds('app:one')).toBe(false);
    // Nothing of the run is left ticking.
    expect(jest.getTimerCount()).toBe(0);
  });

  it('renews its lease before every call', async () => {
    const phone = newPhone();
    await seedFullReport(phone);
    const one = runtime(phone);
    const renew = jest.spyOn(one.lease, 'renew');

    await one.runner.run();

    expect(renew).toHaveBeenCalledTimes(one.server.calls.length);
    expect(renew.mock.calls.every(([holder]) => holder === 'app:one')).toBe(
      true,
    );
  });

  it('killed at every gateway boundary, it sends the report whole, once, when the app opens again', async () => {
    const boundaries = 5; // submit, two uploads, review, publish
    for (let at = 1; at <= boundaries; at += 1) {
      for (const landed of [false, true]) {
        const base = newPhone();
        await seedFullReport(base);
        const doomed = base.restart();
        let clock = Date.parse('2026-12-01T15:00:00.000Z');
        const server = fakeKlimaServer();
        let calls = 0;
        const kill: Handler = async (_call, apply) => {
          calls += 1;
          if (calls !== at) {
            apply();
            return new Response(null, { status: 204 });
          }
          // The server did it (or not), and the app died before hearing back.
          if (landed) apply();
          doomed.connection.close();
          throw new Error('the app was killed');
        };
        for (const step of [Step.SUBMIT, Step.UPLOAD, Step.PUBLISH]) {
          server.always(step, kill);
        }
        server.always(Step.REVIEW, async (call, apply) => {
          await kill(call, apply);
          return new Response(
            JSON.stringify({
              status: 'revisado',
              covered: [],
              missing: [],
              inaudible: false,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        });
        const dead = runtime(doomed, {
          server,
          holder: 'app:dead',
          clock: () => clock,
        });
        const first = await dead.runner.run();
        expect(first.error).not.toBeNull();

        // Opened again later: the dead runtime's lease has lapsed.
        clock += OUTBOX_LEASE_TTL_MS + 1;
        const reopened = doomed.restart();
        const next = runtime(reopened, {
          server,
          holder: 'app:next',
          clock: () => clock,
        });
        const outcome = await next.runner.run();

        const report = await stored(reopened, 'r1');
        expect([at, landed, outcome.result?.sent, report?.stage]).toEqual([
          at,
          landed,
          1,
          SyncStage.DONE,
        ]);
        expect(
          report?.media.map(item => [item.id, item.uploaded, item.skipped]),
        ).toEqual([
          ['r1-m1', true, undefined],
          ['r1-m2', true, undefined],
        ]);
        expect([...server.reports.keys()]).toEqual(['r1']);
        expect([...server.media.keys()].sort()).toEqual(['r1-m1', 'r1-m2']);
        expect([...server.posted]).toEqual(['r1']);
      }
    }
  });

  it('two runs asked at once make one run and one follow-up', async () => {
    const phone = newPhone();
    await seedPlainReport(phone, 'r1', '2026-12-01T12:00:00.000Z');
    const one = runtime(phone);
    const submit = gate();
    one.server.once(Step.SUBMIT, submit.handler);

    const first = one.runner.run();
    const second = one.runner.run();
    const third = one.runner.run();
    await until(() => one.server.calls.length === 1);
    submit.open();
    const outcomes = await Promise.all([first, second, third]);

    // The first run sent r1; the single follow-up found nothing left.
    expect(one.sending).toEqual([true, false, true, false]);
    expect(one.ended.map(outcome => outcome.result?.sent)).toEqual([1, 0]);
    expect(steps(one.server)).toEqual(['submit', 'publish']);
    expect(outcomes[0]).toBe(outcomes[1]);
    expect(outcomes[1]).toBe(outcomes[2]);
    expect(outcomes[0].result?.sent).toBe(0);
  });
});

describe('one sender per phone', () => {
  it('a lease held by another runtime skips the run', async () => {
    const base = newPhone();
    await seedFullReport(base);
    const server = fakeKlimaServer();
    const upload = gate();
    server.once(Step.UPLOAD, upload.handler);
    const a = runtime(base.restart(), { server, holder: 'app:a' });
    const b = runtime(base.restart(), { server, holder: 'bg:b' });

    const running = a.runner.run();
    await until(() => server.calls.length === 2);
    const skipped = await b.runner.run();

    expect(skipped).toMatchObject({
      skipped: RunSkip.LEASE_HELD,
      result: null,
    });
    expect(b.sending).toEqual([]);
    expect(steps(server)).toEqual(['submit', 'upload:r1-m1']);

    upload.open();
    expect((await running).result?.sent).toBe(1);
    const after = await b.runner.run();
    expect(after).toMatchObject({ skipped: null, result: { sent: 0 } });
  });

  it('a run that lost its lease writes nothing, and its request is aborted', async () => {
    startFakeClock();
    const base = newPhone();
    await seedFullReport(base);
    const server = fakeKlimaServer();
    server.once(Step.UPLOAD, never);
    const first = base.restart();
    const second = base.restart();
    const a = runtime(first, { server, holder: 'app:a' });
    const b = runtime(second, { server, holder: 'bg:b' });

    const running = a.runner.run();
    await until(() => server.calls.length === 2);
    const before = rows(second);
    // The phone froze the app past the lease (no timer ran); another runtime took it.
    jest.setSystemTime(Date.now() + OUTBOX_LEASE_TTL_MS + 1);
    expect(b.lease.acquire('bg:b')).toBe(true);
    await jest.advanceTimersByTimeAsync(LEASE_RENEW_EVERY_MS);
    const outcome = await running;

    expect(server.calls[1].signal?.aborted).toBe(true);
    expect(outcome.error).not.toBeNull();
    expect(rows(second)).toEqual(before);
    expect(b.lease.holds('bg:b')).toBe(true);
    expect(steps(server)).toEqual(['submit', 'upload:r1-m1']);
  });

  it('an answer that lands after the lease was lost is not written', async () => {
    const base = newPhone();
    await seedFullReport(base);
    const server = fakeKlimaServer();
    let clock = Date.parse('2026-12-01T15:00:00.000Z');
    const first = base.restart();
    const second = base.restart();
    const a = runtime(first, { server, holder: 'app:a', clock: () => clock });
    const b = runtime(second, { server, holder: 'bg:b', clock: () => clock });
    server.once(Step.UPLOAD, async (_call, apply) => {
      clock += OUTBOX_LEASE_TTL_MS + 1;
      b.lease.acquire('bg:b');
      apply();
      return new Response(null, { status: 204 });
    });
    const report = async () => stored(second, 'r1');
    const beforeUpload = { stage: SyncStage.SAVED, uploaded: false };

    const outcome = await a.runner.run();

    expect(outcome.error).not.toBeNull();
    expect(await report()).toMatchObject({
      stage: beforeUpload.stage,
      media: [
        expect.objectContaining({ uploaded: beforeUpload.uploaded }),
        expect.objectContaining({ uploaded: false }),
      ],
    });
  });

  it('a long upload keeps its lease: it is renewed while the file goes', async () => {
    startFakeClock();
    const base = newPhone();
    await seedFullReport(base);
    const server = fakeKlimaServer();
    const UPLOAD_MS = 200_000; // longer than the lease, shorter than its deadline
    server.once(Step.UPLOAD, async (_call, apply) => {
      await new Promise(resolve => setTimeout(resolve, UPLOAD_MS));
      apply();
      return new Response(null, { status: 204 });
    });
    const a = runtime(base.restart(), { server, holder: 'app:a' });
    const b = runtime(base.restart(), { server, holder: 'bg:b' });

    const running = a.runner.run();
    await until(() => server.calls.length === 2);
    await jest.advanceTimersByTimeAsync(OUTBOX_LEASE_TTL_MS + 30_000);
    expect(b.lease.acquire('bg:b')).toBe(false);
    await jest.advanceTimersByTimeAsync(UPLOAD_MS);
    const outcome = await running;

    expect(outcome).toMatchObject({ error: null, result: { sent: 1 } });
    expect(server.calls[1].signal?.aborted).toBe(false);
  });
});

describe('one person per run', () => {
  it('only the signed-in owner’s entries are sent', async () => {
    const phone = newPhone();
    await seedPlainReport(phone, 'ana-1', '2026-12-01T11:00:00.000Z');
    await seedPlainReport(phone, 'ana-2', '2026-12-01T12:00:00.000Z');
    await seedPlainReport(phone, 'beto-1', '2026-12-01T13:00:00.000Z', BETO);
    const anaRows = rows(phone).filter(
      row => (row as { owner_id: string }).owner_id === OWNER,
    );
    const beto = runtime(phone, { session: fakeSession(BETO) });

    const outcome = await beto.runner.run();

    expect(outcome.result?.sent).toBe(1);
    expect(beto.server.calls.map(call => [call.reportId, call.sub])).toEqual([
      ['beto-1', BETO],
      ['beto-1', BETO],
    ]);
    expect(
      rows(phone).filter(
        row => (row as { owner_id: string }).owner_id === OWNER,
      ),
    ).toEqual(anaRows);
    expect(await beto.runner.counts()).toEqual({
      pendingMine: 0,
      othersWaiting: 2,
      needsAttention: null,
    });
  });

  it('another person signing in never touches the first person’s entries, and sees only how many', async () => {
    const phone = newPhone();
    await seedPlainReport(phone, 'ana-1', '2026-12-01T11:00:00.000Z');
    await seedFullReport(phone, 'ana-2');
    const session = fakeSession(OWNER);
    session.signOut();
    session.signIn(BETO);
    const before = rows(phone);
    const app = runtime(phone, { session });

    const asBeto = await app.runner.run();

    expect(asBeto).toMatchObject({ ownerId: BETO, result: { sent: 0 } });
    expect(app.server.calls).toEqual([]);
    expect(rows(phone)).toEqual(before);
    expect(await app.runner.counts()).toEqual({
      pendingMine: 0,
      othersWaiting: 2,
      needsAttention: null,
    });

    session.signOut();
    session.signIn(OWNER);
    const asAna = await app.runner.run();
    expect(asAna.result?.sent).toBe(2);
    expect(app.server.calls.every(call => call.sub === OWNER)).toBe(true);
  });

  it('a token of someone else is never sent: the run stops and the report waits', async () => {
    const phone = newPhone();
    await seedPlainReport(phone, 'r1', '2026-12-01T12:00:00.000Z');
    const session = fakeSession(OWNER);
    session.holdTokenOf(BETO);
    const app = runtime(phone, { session });

    const outcome = await app.runner.run();

    expect(app.server.calls).toEqual([]);
    expect(outcome.result?.stoppedBy).toBe('UNAUTHORIZED');
    expect((await stored(phone, 'r1'))?.stage).toBe(SyncStage.PENDING);
  });

  it('signing out mid-upload aborts the request, leaves the report as it was, and sends nothing after', async () => {
    startFakeClock();
    const phone = newPhone();
    await seedFullReport(phone);
    const app = runtime(phone);
    app.server.once(Step.UPLOAD, never);

    const running = app.runner.run();
    await until(() => app.server.calls.length === 2);
    const inFlight = rows(phone);
    app.session.signOut();
    await jest.advanceTimersByTimeAsync(SESSION_CHECK_EVERY_MS);
    const outcome = await running;

    expect(app.server.calls[1].signal?.aborted).toBe(true);
    expect(outcome.error).not.toBeNull();
    expect(rows(phone)).toEqual(inFlight);
    expect(steps(app.server)).toEqual(['submit', 'upload:r1-m1']);
    expect(app.lease.holds('app:one')).toBe(false);
  });
});

describe('what a failure means: retry later, unless the server refused the report itself', () => {
  it('a 401 renews once and replays once; still refused, the report waits', async () => {
    const phone = newPhone();
    await seedPlainReport(phone, 'r1', '2026-12-01T12:00:00.000Z');
    const app = runtime(phone);
    app.server.always(Step.SUBMIT, async () => refused(401, 'UNAUTHORIZED'));

    const outcome = await app.runner.run();

    expect(steps(app.server)).toEqual(['submit', 'submit']);
    expect(app.session.tokens.refresh).toHaveBeenCalledTimes(1);
    expect(outcome.result?.stoppedBy).toBe('UNAUTHORIZED');
    expect((await stored(phone, 'r1'))?.stage).toBe(SyncStage.PENDING);
  });

  it('a server error stops the run and keeps everything queued', async () => {
    const phone = newPhone();
    await seedPlainReport(phone, 'r1', '2026-12-01T12:00:00.000Z');
    await seedPlainReport(phone, 'r2', '2026-12-01T13:00:00.000Z');
    const app = runtime(phone);
    app.server.once(Step.SUBMIT, async () => refused(503, 'SERVER_ERROR'));

    const outcome = await app.runner.run();

    expect(outcome.result).toMatchObject({ sent: 0, stoppedBy: 'SERVER_ERROR' });
    expect(outcome.error?.code).toBe('SERVER_ERROR');
    expect(steps(app.server)).toEqual(['submit']);
    expect((await stored(phone, 'r1'))?.stage).toBe(SyncStage.PENDING);
  });

  it('an upload that never answers ends at its deadline as NETWORK, and the file waits', async () => {
    startFakeClock();
    const phone = newPhone();
    await seedFullReport(phone);
    const app = runtime(phone);
    app.server.once(Step.UPLOAD, never);

    const running = app.runner.run();
    await until(() => app.server.calls.length === 2);
    await jest.advanceTimersByTimeAsync(900_000);
    const outcome = await running;

    expect(outcome.result?.stoppedBy).toBe('NETWORK');
    const report = await stored(phone, 'r1');
    expect(report?.stage).toBe(SyncStage.SAVED);
    expect(report?.media.map(item => [item.uploaded, item.skipped])).toEqual([
      [false, undefined],
      [false, undefined],
    ]);
  });

  it('a refused access keeps the report queued and lets the rest through', async () => {
    const phone = newPhone();
    await seedPlainReport(phone, 'r1', '2026-12-01T11:00:00.000Z');
    await seedPlainReport(phone, 'r2', '2026-12-01T12:00:00.000Z');
    const app = runtime(phone);
    app.server.once(Step.SUBMIT, async () => refused(403, 'FORBIDDEN'));

    const outcome = await app.runner.run();

    expect(outcome.result).toMatchObject({ sent: 1, blocked: 1, rejected: 0 });
    expect(await stored(phone, 'r1')).toMatchObject({
      stage: SyncStage.PENDING,
      accessRefused: true,
    });
    expect((await stored(phone, 'r2'))?.stage).toBe(SyncStage.DONE);
    expect(await app.runner.counts()).toMatchObject({
      pendingMine: 1,
      needsAttention: 'refused: FORBIDDEN',
    });
  });

  it('a report the server refuses is REJECTED, as the web does, and a refused file is left out with the notice', async () => {
    const phone = newPhone();
    await seedPlainReport(phone, 'r1', '2026-12-01T11:00:00.000Z');
    await seedPlainReport(phone, 'r2', '2026-12-01T12:00:00.000Z');
    await capture(phone, 'r2', photo('m1'));
    await phone.store.update('r2', item => {
      item.capturing = false;
    });
    const app = runtime(phone);
    app.server.once(Step.SUBMIT, async () => refused(400, 'BAD_REQUEST'));
    app.server.once(Step.UPLOAD, async () => refused(415, 'BAD_REQUEST'));

    const outcome = await app.runner.run();

    expect(outcome.result).toMatchObject({ sent: 1, rejected: 1 });
    expect((await stored(phone, 'r1'))?.stage).toBe(SyncStage.REJECTED);
    expect(await stored(phone, 'r2')).toMatchObject({
      stage: SyncStage.DONE,
      media: [
        expect.objectContaining({
          uploaded: true,
          skipped: SkipReason.UNSUPPORTED,
        }),
      ],
    });
    expect((await app.runner.counts())?.needsAttention).toBe(
      'refused: BAD_REQUEST',
    );
  });

  it('a fence that trips inside the shared logic’s own error path is caught: retry later, never REJECTED', async () => {
    const base = newPhone();
    await seedPlainReport(base, 'r1', '2026-12-01T12:00:00.000Z');
    let clock = Date.parse('2026-12-01T15:00:00.000Z');
    const first = base.restart();
    const second = base.restart();
    const server = fakeKlimaServer();
    const a = runtime(first, { server, holder: 'app:a', clock: () => clock });
    const b = runtime(second, { server, holder: 'bg:b', clock: () => clock });
    // A final refusal arrives after the lease was lost: writing it down is refused.
    server.once(Step.SUBMIT, async () => {
      clock += OUTBOX_LEASE_TTL_MS + 1;
      b.lease.acquire('bg:b');
      return refused(400, 'BAD_REQUEST');
    });

    const outcome = await a.runner.run();

    expect(outcome).toMatchObject({ skipped: null, result: null });
    expect(outcome.error?.code).toBe('UNKNOWN');
    expect((await stored(second, 'r1'))?.stage).toBe(SyncStage.PENDING);
    expect(logger.error).toHaveBeenCalled();
  });

  it('a prune that fails never stops the send', async () => {
    const base = newPhone();
    await base.store.save(
      entry('old', '2026-10-01T12:00:00.000Z', {
        stage: SyncStage.DONE,
        submission: {
          ...entry('old', '2026-10-01T12:00:00.000Z').submission,
          reportDate: '2026-10-01',
        },
      }),
    );
    await seedPlainReport(base, 'r1', '2026-12-01T12:00:00.000Z');
    const failingDeletes =
      (inner: RunStatement): RunStatement =>
      (sql, params) => {
        if (sql.startsWith('DELETE FROM outbox_entries')) {
          throw new Error('disk I/O error');
        }
        return inner(sql, params);
      };
    const phone = base.restart({ run: failingDeletes });
    const app = runtime(phone);

    const outcome = await app.runner.run();

    expect(outcome.result?.sent).toBe(1);
    expect(logger.error).toHaveBeenCalled();
    expect((await stored(phone, 'old'))?.stage).toBe(SyncStage.DONE);
  });

  it('a file the phone cannot read during a run is retry later, never MISSING', async () => {
    const base = newPhone();
    await seedFullReport(base);
    const locked = base.restart({
      fs: {
        ...nodeFileSystem,
        exists: async () => {
          throw new Error('Operation not permitted');
        },
      },
    });
    const app = runtime(locked);

    const outcome = await app.runner.run();

    expect(outcome.result?.stoppedBy).toBe('UNKNOWN');
    const report = await stored(locked, 'r1');
    expect(report?.media.map(item => item.skipped)).toEqual([
      undefined,
      undefined,
    ]);
  });

  it('a file probe that never answers ends the run at its deadline as retry later, never MISSING; the next run sends', async () => {
    const base = newPhone();
    await seedFullReport(base);
    let hangs = true;
    const slow = base.restart({
      fs: {
        ...nodeFileSystem,
        stat: file =>
          hangs ? new Promise(() => undefined) : nodeFileSystem.stat(file),
      },
    });
    startFakeClock();
    const app = runtime(slow);

    const running = app.runner.run();
    await jest.advanceTimersByTimeAsync(FILE_PROBE_DEADLINE_MS);
    const outcome = await running;

    expect(outcome.result?.stoppedBy).toBe('UNKNOWN');
    expect(app.lease.holds('app:one')).toBe(false);
    const report = await stored(slow, 'r1');
    expect(report?.media.map(item => item.skipped)).toEqual([
      undefined,
      undefined,
    ]);

    hangs = false;
    expect((await app.runner.run()).result?.sent).toBe(1);
  });

  it('a run that goes past its ceiling is stopped: the lease given back, the entry left to resume', async () => {
    const phone = newPhone();
    await seedPlainReport(phone, 'r1', '2026-12-01T12:00:00.000Z');
    const lease = createSqliteLease(phone.db);
    let stuck = true;
    // Something local that never answers (no deadline of its own reaches it).
    const store: SqliteOutboxStore = {
      ...phone.unbound,
      forOwner: owner => {
        const view = phone.unbound.forOwner(owner);
        return {
          ...view,
          fencedBy: fence => {
            const fenced = view.fencedBy(fence);
            return stuck
              ? { ...fenced, list: () => new Promise(() => undefined) }
              : fenced;
          },
        };
      },
    };
    startFakeClock();
    const app = runtime(phone, {
      open: () => ({ store, lease, files: phone.files }),
    });

    const running = app.runner.run();
    await jest.advanceTimersByTimeAsync(RUN_CEILING_MS);
    const outcome = await running;

    expect(outcome.skipped).toBeNull();
    expect(outcome.error?.code).toBe('NETWORK');
    expect(lease.holds('app:one')).toBe(false);
    expect(app.sending).toEqual([true, false]);
    expect((await stored(phone, 'r1'))?.stage).toBe(SyncStage.PENDING);

    stuck = false;
    expect((await app.runner.run()).result?.sent).toBe(1);
  });
});

describe('when a run does nothing at all', () => {
  it('without signal nothing is attempted and nothing changes', async () => {
    const phone = newPhone();
    await seedFullReport(phone);
    const before = rows(phone);
    const app = runtime(phone, { connected: false });

    const outcome = await app.runner.run();

    expect(outcome).toMatchObject({ skipped: RunSkip.OFFLINE, error: null });
    expect(app.open).not.toHaveBeenCalled();
    expect(app.server.calls).toEqual([]);
    expect(rows(phone)).toEqual(before);
    expect(phone.db.execute('SELECT key FROM onsite_kv').rows).toEqual([]);
  });

  it('with nobody signed in nothing is opened or read', async () => {
    const phone = newPhone();
    const app = runtime(phone, { session: fakeSession(null) });

    expect(await app.runner.run()).toMatchObject({
      skipped: RunSkip.NO_OWNER,
      ownerId: null,
    });
    expect(await app.runner.counts()).toBeNull();
    expect(app.open).not.toHaveBeenCalled();
  });

  it('when it cannot tell the network, it tries', async () => {
    const phone = newPhone();
    await seedPlainReport(phone, 'r1', '2026-12-01T12:00:00.000Z');
    const app = runtime(phone, { connected: null });

    expect((await app.runner.run()).result?.sent).toBe(1);
  });

  it('on iOS with the files locked nothing is opened, and no file is ever called missing', async () => {
    const phone = newPhone();
    await seedFullReport(phone);
    const before = rows(phone);
    const app = runtime(phone, { filesReadable: false });

    const outcome = await app.runner.run();

    expect(outcome).toMatchObject({ skipped: RunSkip.FILES_LOCKED });
    // Reading the counts would open onsite.db too: it waits for the same unlock.
    expect(await app.runner.counts()).toBeNull();
    expect(app.open).not.toHaveBeenCalled();
    expect(rows(phone)).toEqual(before);
  });

  it('an onsite.db that does not open is a skipped run, logged, and the next run sends', async () => {
    const phone = newPhone();
    await seedPlainReport(phone, 'r1', '2026-12-01T12:00:00.000Z');
    const lease = createSqliteLease(phone.db);
    let fails = true;
    const app = runtime(phone, {
      open: () => {
        if (fails) throw new Error('unable to open database file');
        return { store: phone.unbound, lease, files: phone.files };
      },
    });

    const outcome = await app.runner.run();
    expect(outcome).toMatchObject({ skipped: RunSkip.STORAGE });
    expect(outcome.error?.code).toBe('UNKNOWN');
    expect(logger.error).toHaveBeenCalled();
    expect(await app.runner.counts()).toBeNull();

    fails = false;
    expect((await app.runner.run()).result?.sent).toBe(1);
  });
});
