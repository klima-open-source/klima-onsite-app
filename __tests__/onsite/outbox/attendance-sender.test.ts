/**
 * @jest-environment node
 */
import { logger } from '~/core/logger';
import type {
  AttendanceBridge,
  AttendanceSendResult,
} from '../../../src/facial/bridge';
import { createAttendanceSender } from '../../../src/onsite/outbox/attendance-sender';
import { createOutboxController } from '../../../src/onsite/outbox/outbox-controller';
import { RunSkip } from '../../../src/onsite/outbox/runner';
import type {
  OnsiteRunner,
  RunnerEvents,
  RunOutcome,
} from '../../../src/onsite/outbox/runner';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

const PUBLISHED: AttendanceSendResult = {
  published: 2,
  attempted: 2,
  failed: false,
};

function bridgeWith(
  sendPending: () => Promise<AttendanceSendResult>,
): Pick<AttendanceBridge, 'sendPending'> & { sendPending: jest.Mock } {
  return { sendPending: jest.fn(sendPending) };
}

/** A publish that waits until `finish()`. */
function pendingPublish() {
  let finish: (result: AttendanceSendResult) => void = () => undefined;
  const result = new Promise<AttendanceSendResult>(resolve => {
    finish = resolve;
  });
  return { publish: () => result, finish: (r = PUBLISHED) => finish(r) };
}

const SENT: RunOutcome = {
  ownerId: 'ana',
  skipped: null,
  result: {
    sent: 1,
    rejected: 0,
    blocked: 0,
    unpublished: 0,
    held: 0,
    stoppedBy: null,
  },
  error: null,
};

/** A report runner that ends each pass when told to. */
function fakeRunner() {
  const waiting: Array<() => void> = [];
  let events: RunnerEvents | null = null;
  const runner: OnsiteRunner = {
    run: jest.fn(
      () =>
        new Promise<RunOutcome>(resolve => {
          waiting.push(() => {
            events?.ended(SENT);
            resolve(SENT);
          });
        }),
    ),
    counts: async () => ({
      pendingMine: 0,
      othersWaiting: 0,
      needsAttention: null,
    }),
  };
  return {
    make: (next: RunnerEvents) => {
      events = next;
      return runner;
    },
    runner,
    finishRun: () => waiting.shift()?.(),
  };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

afterEach(() => {
  jest.clearAllMocks();
});

describe('createAttendanceSender', () => {
  it('two triggers make one attendance publish', async () => {
    const pending = pendingPublish();
    const bridge = bridgeWith(pending.publish);
    const send = createAttendanceSender({
      bridge,
      isConnected: async () => true,
    });

    const first = send();
    const second = send();
    await flush();
    pending.finish();

    expect(await first).toEqual(PUBLISHED);
    expect(await second).toEqual(PUBLISHED);
    expect(bridge.sendPending).toHaveBeenCalledTimes(1);
  });

  it('without signal the attendance sender does nothing', async () => {
    const bridge = bridgeWith(async () => PUBLISHED);
    const send = createAttendanceSender({
      bridge,
      isConnected: async () => false,
    });

    expect(await send()).toBeNull();
    expect(bridge.sendPending).not.toHaveBeenCalled();
  });

  it('a failed publish is logged once, without anyone’s data, and waits for the next trigger', async () => {
    const bridge = bridgeWith(async () => ({
      published: 0,
      attempted: 3,
      failed: true,
    }));
    const send = createAttendanceSender({
      bridge,
      isConnected: async () => true,
    });

    expect(await send()).toMatchObject({ failed: true });
    await flush();

    expect(bridge.sendPending).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(jest.mocked(logger.error).mock.calls[0][0]).toBe(
      'attendance-sender',
    );
  });

  it('a publish that throws never throws out of the sender', async () => {
    const bridge = bridgeWith(async () => {
      throw new Error('zentrack.db is locked');
    });
    const send = createAttendanceSender({
      bridge,
      isConnected: async () => {
        throw new Error('NetInfo is gone');
      },
    });

    await expect(send()).resolves.toBeNull();
    expect(logger.error).toHaveBeenCalledWith(
      'attendance-sender',
      expect.anything(),
    );
  });
});

describe('the attendance sender on Klima’s triggers', () => {
  function wire(options: { owner?: string | null; bridge: AttendanceBridgeLike }) {
    const reports = fakeRunner();
    const send = createAttendanceSender({
      bridge: options.bridge,
      isConnected: async () => true,
    });
    const controller = createOutboxController({
      runner: reports.make,
      ownerId: () => (options.owner === undefined ? 'ana' : options.owner),
      isActive: () => true,
      sendAttendance: send,
    });
    return { controller, reports };
  }

  type AttendanceBridgeLike = Pick<AttendanceBridge, 'sendPending'>;

  it('the report runner never waits for the attendance sender, and attendance goes after it', async () => {
    const order: string[] = [];
    const publish = pendingPublish();
    const bridge = bridgeWith(() => {
      order.push('attendance');
      return publish.publish();
    });
    const { controller, reports } = wire({ bridge });

    const triggered = controller.trigger();
    await flush();
    expect(bridge.sendPending).not.toHaveBeenCalled(); // never before the reports
    order.push('reports');
    reports.finishRun();
    // The trigger settles while the attendance publish never does.
    await triggered;

    expect(order).toEqual(['reports', 'attendance']);
    publish.finish();
  });

  it('an attendance failure never stops the report queue', async () => {
    const bridge = bridgeWith(async () => {
      throw new Error('publish failed');
    });
    const { controller, reports } = wire({ bridge });

    const first = controller.trigger();
    await flush();
    reports.finishRun();
    await first;
    const second = controller.trigger();
    await flush();
    reports.finishRun();
    await second;

    expect(reports.runner.run).toHaveBeenCalledTimes(2);
    expect(controller.snapshot().lastError).toBeNull();
  });

  it('signed out, nothing is published from Klima’s triggers', async () => {
    const bridge = bridgeWith(async () => PUBLISHED);
    const { controller, reports } = wire({ owner: null, bridge });

    await controller.trigger();
    await controller.sendNow();
    controller.setActive(true);
    await flush();

    expect(bridge.sendPending).not.toHaveBeenCalled();
    expect(reports.runner.run).not.toHaveBeenCalled();
  });

  it('a skipped report run (no signal) still lets attendance decide for itself', async () => {
    const bridge = bridgeWith(async () => PUBLISHED);
    const skipped: RunOutcome = {
      ownerId: 'ana',
      skipped: RunSkip.OFFLINE,
      result: null,
      error: null,
    };
    const controller = createOutboxController({
      runner: () => ({
        run: async () => skipped,
        counts: async () => null,
      }),
      ownerId: () => 'ana',
      isActive: () => true,
      sendAttendance: createAttendanceSender({
        bridge,
        isConnected: async () => false,
      }),
    });

    await controller.trigger();
    await flush();

    expect(bridge.sendPending).not.toHaveBeenCalled();
  });
});
