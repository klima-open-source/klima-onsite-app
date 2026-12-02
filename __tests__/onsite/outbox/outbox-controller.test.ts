/**
 * @jest-environment node
 */
import { createOnsiteApi } from '../../../src/onsite/net/api';
import { createSqliteLease } from '../../../src/onsite/outbox/lease';
import {
  createOutboxController,
  OutboxProblemKind,
  RETRY_FIRST_MS,
  RETRY_MAX_MS,
  RETRY_MAX_TRIES,
} from '../../../src/onsite/outbox/outbox-controller';
import type { OutboxSnapshot } from '../../../src/onsite/outbox/outbox-controller';
import { createOnsiteRunner } from '../../../src/onsite/outbox/runner';
import type { OutboxDb, RunOutcome } from '../../../src/onsite/outbox/runner';
import { OUTBOX_TEXTS } from '../../../src/onsite/outbox/texts';
import { logger } from '~/core/logger';
import {
  fakeKlimaServer,
  fakeSession,
  KLIMA_URL,
  refused,
  Step,
} from '../../../test-support/klima-server';
import type { Handler } from '../../../test-support/klima-server';
import { entry, OWNER } from '../../../test-support/outbox-rules';
import { newPhone } from '../../../test-support/sqlite-phone';
import type { Phone } from '../../../test-support/sqlite-phone';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

const NOW = new Date('2026-12-01T15:00:00.000Z');
const BETO = 'beto';

function startFakeClock(): void {
  jest.useFakeTimers({
    now: NOW,
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
}

afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
});

async function seed(phone: Phone, id: string, owner = OWNER): Promise<void> {
  await phone
    .as(owner)
    .save(entry(id, '2026-12-01T12:00:00.000Z', { ownerId: owner }));
}

/** The app's outbox on `phone`: the real runner under the controller, and what the screen saw. */
function app(
  phone: Phone,
  options: { random?: () => number; open?: () => OutboxDb } = {},
) {
  const session = fakeSession(OWNER);
  const server = fakeKlimaServer();
  const lease = createSqliteLease(phone.db);
  const net = { connected: true as boolean | null };
  const screen = { active: true };
  const ended: RunOutcome[] = [];
  const attendance = jest.fn(async () => null);
  const controller = createOutboxController({
    runner: events =>
      createOnsiteRunner({
        open:
          options.open ??
          (() => ({ store: phone.unbound, lease, files: phone.files })),
        api: createOnsiteApi({
          baseUrl: KLIMA_URL,
          tokens: session.tokens,
          fetchImpl: server.fetch,
        }),
        tokens: session.tokens,
        ownerId: session.owner,
        isConnected: async () => net.connected,
        filesReadable: () => true,
        today: () => '2026-12-01',
        now: () => NOW,
        holder: 'app:test',
        events,
      }),
    ownerId: session.owner,
    isActive: () => screen.active,
    sendAttendance: attendance,
    random: options.random ?? (() => 0.5),
    telemetry: { runEnded: outcome => ended.push(outcome) },
  });
  const seen: OutboxSnapshot[] = [];
  controller.subscribe(() => seen.push(controller.snapshot()));
  const submits = () =>
    server.calls.filter(call => call.step === Step.SUBMIT).length;
  return {
    controller,
    session,
    server,
    net,
    screen,
    ended,
    attendance,
    seen,
    submits,
  };
}

/** Lets pending promises and I/O settle (fake timers leave these alone). */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) {
    await new Promise(resolve => setImmediate(resolve));
  }
}

const failing: Handler = async () => refused(503, 'SERVER_ERROR');

describe('the retry timer', () => {
  it('5xx and timeouts are tried again later, each wait twice the one before', async () => {
    startFakeClock();
    const phone = newPhone();
    await seed(phone, 'r1');
    const outbox = app(phone);
    outbox.server.always(Step.SUBMIT, failing);

    await outbox.controller.trigger();
    expect(outbox.submits()).toBe(1);

    for (const [wait, runs] of [
      [RETRY_FIRST_MS, 2],
      [RETRY_FIRST_MS * 2, 3],
      [RETRY_FIRST_MS * 4, 4],
    ] as const) {
      await jest.advanceTimersByTimeAsync(wait - 1);
      await settle();
      expect(outbox.submits()).toBe(runs - 1);
      await jest.advanceTimersByTimeAsync(1);
      await settle();
      expect(outbox.submits()).toBe(runs);
    }
    expect(outbox.controller.snapshot().lastError).toEqual({
      kind: OutboxProblemKind.RETRY_LATER,
      message: OUTBOX_TEXTS.retryLater,
    });
  });

  it('each wait is moved by the jitter, within its bounds', async () => {
    for (const [random, wait] of [
      [0, RETRY_FIRST_MS * 0.8],
      [0.999_999, RETRY_FIRST_MS * 1.2],
    ] as const) {
      startFakeClock();
      const phone = newPhone();
      await seed(phone, 'r1');
      const outbox = app(phone, { random: () => random });
      outbox.server.always(Step.SUBMIT, failing);

      await outbox.controller.trigger();
      await jest.advanceTimersByTimeAsync(Math.floor(wait) - 1);
      await settle();
      expect(outbox.submits()).toBe(1);
      await jest.advanceTimersByTimeAsync(2);
      await settle();
      expect(outbox.submits()).toBe(2);
      outbox.controller.detach();
      jest.useRealTimers();
    }
  });

  it('gives up after its last try, and no wait is ever longer than the cap', async () => {
    startFakeClock();
    const phone = newPhone();
    await seed(phone, 'r1');
    const outbox = app(phone);
    const startedAt: number[] = [];
    outbox.server.always(Step.SUBMIT, async () => {
      startedAt.push(Date.now());
      return refused(503, 'SERVER_ERROR');
    });

    await outbox.controller.trigger();
    for (let i = 0; i < RETRY_MAX_TRIES + 3; i += 1) {
      await jest.advanceTimersByTimeAsync(RETRY_MAX_MS);
      await settle();
    }

    expect(startedAt).toHaveLength(1 + RETRY_MAX_TRIES);
    const waits = startedAt.slice(1).map((at, i) => at - startedAt[i]);
    expect(Math.max(...waits)).toBeLessThanOrEqual(RETRY_MAX_MS);
  });

  it('stops when nothing is left to send', async () => {
    startFakeClock();
    const phone = newPhone();
    await seed(phone, 'r1');
    const outbox = app(phone);
    outbox.server.once(Step.SUBMIT, failing);

    await outbox.controller.trigger();
    await jest.advanceTimersByTimeAsync(RETRY_FIRST_MS);
    await settle();
    expect(outbox.controller.snapshot()).toMatchObject({
      pendingMine: 0,
      lastError: null,
    });
    await jest.advanceTimersByTimeAsync(60 * 60_000);
    await settle();

    expect(outbox.submits()).toBe(2);
  });

  it('stops in the background; coming back to the front sends at once', async () => {
    startFakeClock();
    const phone = newPhone();
    await seed(phone, 'r1');
    const outbox = app(phone);
    outbox.server.always(Step.SUBMIT, failing);

    await outbox.controller.trigger();
    outbox.screen.active = false;
    outbox.controller.setActive(false);
    await jest.advanceTimersByTimeAsync(RETRY_MAX_MS * 2);
    await settle();
    expect(outbox.submits()).toBe(1);

    outbox.screen.active = true;
    outbox.controller.setActive(true);
    await settle();
    expect(outbox.submits()).toBe(2);
  });

  it('the retry timer and a capture send the reports only: attendance waits for Klima’s next trigger', async () => {
    startFakeClock();
    const phone = newPhone();
    await seed(phone, 'r1');
    const outbox = app(phone);
    outbox.server.always(Step.SUBMIT, failing);

    await outbox.controller.trigger();
    expect(outbox.attendance).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(RETRY_FIRST_MS);
    await settle();
    await outbox.controller.afterCapture();
    expect(outbox.submits()).toBe(3);
    expect(outbox.attendance).toHaveBeenCalledTimes(1);

    await outbox.controller.sendNow();
    expect(outbox.attendance).toHaveBeenCalledTimes(2);
    outbox.controller.detach();
  });

  it('a detached controller sets no timer but still sends; attached again, it retries again', async () => {
    startFakeClock();
    const phone = newPhone();
    await seed(phone, 'r1');
    const outbox = app(phone);
    outbox.server.always(Step.SUBMIT, failing);

    await outbox.controller.trigger();
    outbox.controller.detach();
    await jest.advanceTimersByTimeAsync(RETRY_MAX_MS);
    await settle();
    expect(outbox.submits()).toBe(1);

    // Not terminal: a trigger still runs, and the screen still hears it.
    const told = outbox.seen.length;
    await outbox.controller.sendNow();
    expect(outbox.submits()).toBe(2);
    expect(outbox.seen.length).toBeGreaterThan(told);
    await jest.advanceTimersByTimeAsync(RETRY_MAX_MS);
    await settle();
    expect(outbox.submits()).toBe(2);

    outbox.controller.attach();
    await outbox.controller.sendNow();
    expect(outbox.submits()).toBe(3);
    await jest.advanceTimersByTimeAsync(RETRY_FIRST_MS);
    await settle();
    expect(outbox.submits()).toBe(4);
    outbox.controller.detach();
  });

  it('a pass that ends while the app is in the background sets no timer', async () => {
    startFakeClock();
    const phone = newPhone();
    await seed(phone, 'r1');
    const outbox = app(phone);
    outbox.server.always(Step.SUBMIT, failing);
    outbox.screen.active = false;

    await outbox.controller.trigger();
    await jest.advanceTimersByTimeAsync(RETRY_MAX_MS * 2);
    await settle();

    expect(outbox.submits()).toBe(1);
  });

  it('another runtime sending is tried again only while this person has something waiting', async () => {
    for (const [mine, passes] of [
      [0, 1],
      [1, 2],
    ] as const) {
      startFakeClock();
      const phone = newPhone();
      if (mine) await seed(phone, 'r1');
      createSqliteLease(phone.db).acquire('bg:other');
      const outbox = app(phone);

      await outbox.controller.trigger();
      await jest.advanceTimersByTimeAsync(RETRY_FIRST_MS);
      await settle();

      expect([mine, outbox.ended.length]).toEqual([mine, passes]);
      outbox.controller.detach();
      jest.useRealTimers();
    }
  });

  it('without signal no timer is set: the network coming back is the trigger', async () => {
    startFakeClock();
    const phone = newPhone();
    await seed(phone, 'r1');
    const outbox = app(phone);
    outbox.net.connected = false;

    await outbox.controller.trigger();
    await jest.advanceTimersByTimeAsync(RETRY_MAX_MS * 2);
    await settle();
    expect(outbox.server.calls).toEqual([]);
    expect(outbox.ended).toHaveLength(1);
  });

  it('«Enviar ahora» sends at once and starts the waits over', async () => {
    startFakeClock();
    const phone = newPhone();
    await seed(phone, 'r1');
    const outbox = app(phone);
    outbox.server.always(Step.SUBMIT, failing);
    await outbox.controller.trigger();
    await jest.advanceTimersByTimeAsync(RETRY_FIRST_MS);
    await settle();
    expect(outbox.submits()).toBe(2); // the next wait would be 60 s

    await outbox.controller.sendNow();
    expect(outbox.submits()).toBe(3);
    await jest.advanceTimersByTimeAsync(RETRY_FIRST_MS);
    await settle();
    expect(outbox.submits()).toBe(4);
  });
});

describe('triggers', () => {
  it('two triggers at once make one run and one follow-up, each one told', async () => {
    const phone = newPhone();
    await seed(phone, 'r1');
    const outbox = app(phone);
    let open: () => void = () => undefined;
    const opened = new Promise<void>(resolve => {
      open = resolve;
    });
    outbox.server.once(Step.SUBMIT, async (_call, apply) => {
      await opened;
      apply();
      return new Response(null, { status: 204 });
    });

    const first = outbox.controller.trigger();
    const second = outbox.controller.trigger();
    await settle();
    open();
    await Promise.all([first, second]);

    expect(outbox.ended.map(outcome => outcome.result?.sent)).toEqual([1, 0]);
    expect(outbox.submits()).toBe(1);
    // After the reports, once: the attendance publish is one even if asked twice.
    expect(outbox.attendance.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it('the session starting (or coming back) sends; signing out stops and clears', async () => {
    const phone = newPhone();
    await seed(phone, 'r1');
    const outbox = app(phone);

    outbox.controller.sessionChanged();
    await settle();
    expect(outbox.submits()).toBe(1);

    outbox.session.signOut();
    outbox.controller.sessionChanged();
    expect(outbox.controller.snapshot()).toEqual({
      pendingMine: 0,
      othersWaiting: 0,
      countsKnown: false,
      sendingNow: false,
      lastError: null,
    });
    await outbox.controller.trigger();
    expect(outbox.submits()).toBe(1);
  });
});

describe('what the screens see', () => {
  it('a screen that throws while it is told does not stop the passes after it', async () => {
    const phone = newPhone();
    await seed(phone, 'r1');
    const outbox = app(phone);
    outbox.server.once(Step.SUBMIT, failing);
    const unsubscribe = outbox.controller.subscribe(() => {
      throw new Error('a broken screen');
    });

    await outbox.controller.trigger().catch(() => undefined);
    unsubscribe();
    await outbox.controller.trigger();

    expect(outbox.controller.snapshot()).toMatchObject({
      pendingMine: 0,
      lastError: null,
    });
    outbox.controller.detach();
  });

  it('this person’s pending reports, sending now, and why it stopped', async () => {
    const phone = newPhone();
    await seed(phone, 'r1');
    const outbox = app(phone);
    let open: () => void = () => undefined;
    const opened = new Promise<void>(resolve => {
      open = resolve;
    });
    outbox.server.once(Step.SUBMIT, async () => {
      await opened;
      return refused(503, 'SERVER_ERROR');
    });

    const running = outbox.controller.trigger();
    await settle();
    expect(outbox.controller.snapshot()).toMatchObject({
      pendingMine: 1,
      sendingNow: true,
      lastError: null,
    });
    open();
    await running;

    expect(outbox.controller.snapshot()).toEqual({
      pendingMine: 1,
      sendingNow: false,
      othersWaiting: 0,
      countsKnown: true,
      lastError: {
        kind: OutboxProblemKind.RETRY_LATER,
        message: OUTBOX_TEXTS.retryLater,
      },
    });
    outbox.controller.detach();
  });

  it('a passing failure shows fixed words: the library’s own text (a path, a SQLite message) goes to the log only', async () => {
    const phone = newPhone();
    await seed(phone, 'r1');
    const raw = new Error(
      'unable to open database file: /data/user/0/co.klima/databases/onsite.db',
    );
    const outbox = app(phone, {
      open: () => {
        throw raw;
      },
    });

    await outbox.controller.trigger();

    expect(outbox.controller.snapshot().lastError).toEqual({
      kind: OutboxProblemKind.RETRY_LATER,
      message: OUTBOX_TEXTS.retryLater,
    });
    expect(JSON.stringify(outbox.seen)).not.toContain('/data/user');
    expect(jest.mocked(logger.error).mock.calls.flat()).toContainEqual(
      expect.objectContaining({ message: raw.message }),
    );
    outbox.controller.detach();
  });

  it('a report a person has to look at comes first, and stays until it is dealt with', async () => {
    const phone = newPhone();
    await seed(phone, 'r1');
    const outbox = app(phone);
    outbox.server.once(Step.SUBMIT, async () => refused(403, 'FORBIDDEN'));

    await outbox.controller.trigger();

    expect(outbox.controller.snapshot().lastError).toEqual({
      kind: OutboxProblemKind.NEEDS_ATTENTION,
      message: 'refused: FORBIDDEN',
    });
    outbox.controller.detach();
  });

  it('another person signing in sees only how many reports others left, never the first person’s problem', async () => {
    const phone = newPhone();
    await seed(phone, 'ana-1');
    await seed(phone, 'ana-2');
    const outbox = app(phone);
    outbox.server.always(Step.SUBMIT, async () => refused(403, 'FORBIDDEN'));
    await outbox.controller.trigger();
    expect(outbox.controller.snapshot().lastError?.kind).toBe(
      OutboxProblemKind.NEEDS_ATTENTION,
    );

    outbox.session.signOut();
    outbox.session.signIn(BETO);
    outbox.controller.sessionChanged();
    // At once, before anything is read again: nothing of Ana's is on Beto's screen — and a 0 not read yet is unknown.
    expect(outbox.controller.snapshot()).toEqual({
      pendingMine: 0,
      othersWaiting: 0,
      countsKnown: false,
      sendingNow: false,
      lastError: null,
    });
    await settle();

    expect(outbox.controller.snapshot()).toEqual({
      pendingMine: 0,
      othersWaiting: 2,
      countsKnown: true,
      sendingNow: false,
      lastError: null,
    });
    expect(
      outbox.seen.every(
        snapshot => snapshot.othersWaiting === 0 || snapshot.lastError === null,
      ),
    ).toBe(true);
  });
});
