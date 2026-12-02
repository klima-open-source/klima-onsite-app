/**
 * @jest-environment node
 */
import { AppError } from '~/core/errors';
import {
  ChecklistItem,
  SafetyPoint,
  StorePoint,
} from '~/features/reports/checklist';
import type { OutboxMedia } from '~/features/reports/outbox';
import { SkipReason, SyncStage, syncOutbox } from '~/features/reports/outbox';
import {
  PUBLISH_REQUEST_TIMEOUT_MS,
  REVIEW_REQUEST_TIMEOUT_MS,
  SUBMIT_REQUEST_TIMEOUT_MS,
  UPLOAD_MIN_TIMEOUT_MS,
  uploadTimeoutMs,
} from '~/features/reports/outbox-timeouts';
import { ReviewStatus } from '~/features/reports/review';
import { MediaKind } from '~/features/reports/types';
import { createOnsiteApi, HttpMethod } from '../../../src/onsite/net/api';
import type {
  OnsiteApi,
  OnsiteRequest,
  TokenSource,
} from '../../../src/onsite/net/api';
import { createNativeGateway } from '../../../src/onsite/outbox/native-gateway';
import type { NativeFile } from '../../../src/onsite/outbox/sqlite-store';
import {
  entry,
  OWNER,
  REVIEWED_OUTCOME,
  submission,
} from '../../../test-support/outbox-rules';
import { newPhone } from '../../../test-support/sqlite-phone';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

// React Native's FormData, as the phone has it: a part can be a file by its URI.
const RNFormData = jest.requireActual<{ default: typeof FormData }>(
  'react-native/Libraries/Network/FormData',
).default;
const NodeFormData = globalThis.FormData;
beforeAll(() => {
  globalThis.FormData = RNFormData;
});
afterAll(() => {
  globalThis.FormData = NodeFormData;
});

interface Call {
  path: string;
  init: OnsiteRequest;
}

/** The client, as the gateway sees it: what it was asked, and a scripted answer. */
function fakeApi(answer: (call: Call) => Promise<unknown> = async () => null) {
  const calls: Call[] = [];
  const api: OnsiteApi = {
    async request<T>(path: string, init: OnsiteRequest): Promise<T> {
      const call = { path, init };
      calls.push(call);
      return (await answer(call)) as T;
    },
  };
  return { api, calls };
}

const FILE: NativeFile = {
  uri: 'file:///docs/onsite/media/m1.m4a',
  size: 1_000,
  mime: 'audio/mp4',
};

function voiceNote(overrides: Partial<OutboxMedia> = {}): OutboxMedia {
  return {
    id: 'm1',
    kind: MediaKind.AUDIO,
    mime: 'audio/mp4',
    uploaded: false,
    ...overrides,
  };
}

function gatewayOver(
  api: OnsiteApi,
  sizeOfUri: (uri: string) => Promise<number | null> = async () => FILE.size,
) {
  const controller = new AbortController();
  const gateway = createNativeGateway({
    api,
    sizeOfUri,
    signal: controller.signal,
    sentAs: OWNER,
  });
  return { gateway, controller };
}

/** A part of React Native's multipart body, as it goes to the native networking. */
interface RNPart {
  fieldName: string;
  string?: string;
  uri?: string;
  type?: string;
  name?: string;
}

function partsOf(body: OnsiteRequest['body']) {
  if (!(body instanceof RNFormData)) throw new Error('not a multipart body');
  return (body.getParts() as unknown as RNPart[]).map(part =>
    part.uri === undefined
      ? { field: part.fieldName, string: part.string }
      : {
          field: part.fieldName,
          file: { uri: part.uri, type: part.type, name: part.name },
        },
  );
}

describe('createNativeGateway: the four calls of one report', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('submit sends clientNow at the time of sending', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-01T13:00:00.000Z') });
    const { api, calls } = fakeApi();
    const { gateway } = gatewayOver(api);
    const report = submission('r1', '2026-12-01T12:00:00.000Z');

    jest.setSystemTime(new Date('2026-12-01T15:30:00.000Z'));
    await gateway.submit(report);

    expect(calls).toHaveLength(1);
    expect(calls[0].path).toBe('/api/reports');
    expect(calls[0].init).toMatchObject({
      method: HttpMethod.POST,
      timeoutMs: SUBMIT_REQUEST_TIMEOUT_MS,
      body: { ...report, clientNow: '2026-12-01T15:30:00.000Z' },
    });
  });

  it('an upload’s deadline grows with the file', async () => {
    const { api, calls } = fakeApi();
    const small = { ...FILE, size: 10_000 };
    const big = { ...FILE, size: 1_000_000 };
    const sizes = new Map([
      ['file:///small', small.size],
      ['file:///big', big.size],
    ]);
    const { gateway } = gatewayOver(api, async uri => sizes.get(uri) ?? null);

    await gateway.uploadMedia('r1', voiceNote(), {
      ...small,
      uri: 'file:///small',
    });
    await gateway.uploadMedia('r1', voiceNote(), { ...big, uri: 'file:///big' });

    expect(calls.map(call => call.init.timeoutMs)).toEqual([
      UPLOAD_MIN_TIMEOUT_MS,
      uploadTimeoutMs(big.size),
    ]);
    expect(uploadTimeoutMs(big.size)).toBeGreaterThan(UPLOAD_MIN_TIMEOUT_MS);
  });

  it('the multipart carries id, kind, location and the file', async () => {
    const { api, calls } = fakeApi();
    const { gateway } = gatewayOver(api);
    const location = { lat: 9.24, lng: -74.75, accuracy: 12 };

    await gateway.uploadMedia('r1', voiceNote({ location }), FILE);

    expect(calls[0].path).toBe('/api/reports/r1/media');
    expect(calls[0].init.method).toBe(HttpMethod.POST);
    expect(partsOf(calls[0].init.body)).toEqual([
      { field: 'id', string: 'm1' },
      { field: 'kind', string: MediaKind.AUDIO },
      { field: 'location', string: JSON.stringify(location) },
      {
        field: 'file',
        file: { uri: FILE.uri, type: 'audio/mp4', name: 'm1.m4a' },
      },
    ]);
  });

  it('a file without a place goes without the location field, and an unknown type as .bin', async () => {
    const { api, calls } = fakeApi();
    const odd = { ...FILE, mime: 'audio/x-raro' };
    const { gateway } = gatewayOver(api);

    await gateway.uploadMedia(
      'r1',
      voiceNote({ mime: odd.mime, location: null }),
      odd,
    );

    expect(partsOf(calls[0].init.body)).toEqual([
      { field: 'id', string: 'm1' },
      { field: 'kind', string: MediaKind.AUDIO },
      {
        field: 'file',
        file: { uri: FILE.uri, type: 'audio/x-raro', name: 'm1.bin' },
      },
    ]);
  });

  it('every call carries the run’s signal and the person it may go out as', async () => {
    const { api, calls } = fakeApi(async ({ path }) =>
      path.endsWith('/review') ? REVIEWED_OUTCOME : null,
    );
    const { gateway, controller } = gatewayOver(api);

    await gateway.submit(submission('r1', '2026-12-01T12:00:00.000Z'));
    await gateway.uploadMedia('r1', voiceNote(), FILE);
    await gateway.review('r1', null);
    await gateway.publish('r1');

    expect(calls).toHaveLength(4);
    for (const call of calls) {
      expect(call.init.signal).toBe(controller.signal);
      expect(call.init.sentAs).toBe(OWNER);
    }
  });

  it('review and publish go to their paths, within their limits', async () => {
    const { api, calls } = fakeApi(async ({ path }) =>
      path.endsWith('/review') ? REVIEWED_OUTCOME : { outcome: 'posted' },
    );
    const { gateway } = gatewayOver(api);

    await expect(gateway.review('r1', 'Hoy éramos 4.')).resolves.toEqual(
      REVIEWED_OUTCOME,
    );
    await gateway.publish('r1');

    expect(calls[0]).toMatchObject({
      path: '/api/reports/r1/review',
      init: {
        method: HttpMethod.POST,
        body: { residentText: 'Hoy éramos 4.' },
        timeoutMs: REVIEW_REQUEST_TIMEOUT_MS,
        timeoutCode: 'SERVER_ERROR',
        timeoutMessage: 'La revisión tardó demasiado.',
      },
    });
    expect(calls[1]).toMatchObject({
      path: '/api/reports/r1/publish',
      init: { method: HttpMethod.POST, timeoutMs: PUBLISH_REQUEST_TIMEOUT_MS },
    });
  });

  it('a review answer is checked: what the screen reads must be there', async () => {
    const minimal = {
      status: ReviewStatus.REVIEWED,
      covered: [ChecklistItem.DONE],
      missing: [ChecklistItem.SUPPLIES],
      inaudible: false,
    };
    const { api } = fakeApi(async () => minimal);
    const { gateway } = gatewayOver(api);

    await expect(gateway.review('r1', null)).resolves.toEqual({
      ...minimal,
      prompt: null,
      summary: [],
      plan: [],
      tomorrowPlan: [],
      unusablePhotoIds: [],
    });
  });

  it('a review from a newer server (a status or a point this app does not know) is "review unavailable", never a failure', async () => {
    for (const newer of [
      {
        status: 'revisado_parcial',
        covered: [ChecklistItem.DONE],
        missing: [],
        inaudible: false,
      },
      {
        status: ReviewStatus.REVIEWED,
        covered: [ChecklistItem.DONE, 'clima'],
        missing: [],
        inaudible: false,
      },
      {
        status: ReviewStatus.REVIEWED,
        covered: [],
        missing: ['seguridad'],
        inaudible: true,
      },
    ]) {
      const { api } = fakeApi(async () => newer);
      const { gateway } = gatewayOver(api);
      await expect(gateway.review('r1', null)).resolves.toEqual({
        status: ReviewStatus.UNAVAILABLE,
        covered: [],
        missing: [],
        inaudible: newer.inaudible,
        prompt: null,
        summary: [],
        plan: [],
        tomorrowPlan: [],
        unusablePhotoIds: [],
      });
    }
  });

  it('the SST’s and the storekeeper’s reviews arrive with their own points', async () => {
    for (const answer of [
      {
        status: ReviewStatus.REVIEWED,
        covered: [SafetyPoint.TALK, SafetyPoint.PROTECTION],
        missing: [
          SafetyPoint.HAZARDS,
          SafetyPoint.INCIDENTS,
          SafetyPoint.PENDING,
        ],
        inaudible: false,
      },
      {
        status: ReviewStatus.REVIEWED,
        covered: [StorePoint.RUNNING_LOW],
        missing: [StorePoint.MOVEMENTS, StorePoint.EXPECTED, StorePoint.ISSUES],
        inaudible: false,
      },
    ]) {
      const { api } = fakeApi(async () => answer);
      const { gateway } = gatewayOver(api);
      await expect(gateway.review('r1', null)).resolves.toEqual({
        ...answer,
        prompt: null,
        summary: [],
        plan: [],
        tomorrowPlan: [],
        unusablePhotoIds: [],
      });
    }
  });

  it('a review whose points are not all of one report is "review unavailable": never read as another’s', async () => {
    for (const mixed of [
      {
        status: ReviewStatus.REVIEWED,
        covered: [ChecklistItem.DONE],
        missing: [SafetyPoint.TALK],
        inaudible: false,
      },
      {
        status: ReviewStatus.REVIEWED,
        covered: [StorePoint.ISSUES, SafetyPoint.PENDING],
        missing: [],
        inaudible: false,
      },
    ]) {
      const { api } = fakeApi(async () => mixed);
      const { gateway } = gatewayOver(api);
      await expect(gateway.review('r1', null)).resolves.toMatchObject({
        status: ReviewStatus.UNAVAILABLE,
        covered: [],
        missing: [],
      });
    }
  });

  it('a malformed review is SERVER_ERROR, which the shared logic notes and goes on', async () => {
    for (const bad of [
      null,
      'ok',
      { status: 3, covered: [], missing: [], inaudible: false },
      { status: ReviewStatus.REVIEWED, covered: 'x', missing: [] },
      { status: ReviewStatus.REVIEWED, covered: [], missing: [] },
    ]) {
      const { api } = fakeApi(async () => bad);
      const { gateway } = gatewayOver(api);
      await expect(gateway.review('r1', null)).rejects.toMatchObject({
        code: 'SERVER_ERROR',
      });
    }
  });
});

describe('a file that cannot be read is "retry later", never a refusal', () => {
  it('a file gone before its upload is UNKNOWN and nothing is sent', async () => {
    const { api, calls } = fakeApi();
    const { gateway } = gatewayOver(api, async () => null);

    const err = await gateway
      .uploadMedia('r1', voiceNote(), FILE)
      .catch((e: unknown) => e);

    expect(err).toMatchObject({ code: 'UNKNOWN' });
    expect(calls).toEqual([]);
    // Nothing a log could keep: no path, no cause.
    expect((err as AppError).message).not.toContain('media');
    expect((err as AppError).cause).toBeUndefined();
  });

  it('a file whose size changed is UNKNOWN and nothing is sent', async () => {
    const { api, calls } = fakeApi();
    const { gateway } = gatewayOver(api, async () => FILE.size - 1);

    await expect(
      gateway.uploadMedia('r1', voiceNote(), FILE),
    ).rejects.toMatchObject({ code: 'UNKNOWN' });
    expect(calls).toEqual([]);
  });

  it('a file the phone cannot even look at (locked before the first unlock) is UNKNOWN', async () => {
    const { api, calls } = fakeApi();
    const { gateway } = gatewayOver(api, async () => {
      throw new Error('Operation not permitted');
    });

    await expect(
      gateway.uploadMedia('r1', voiceNote(), FILE),
    ).rejects.toMatchObject({ code: 'UNKNOWN' });
    expect(calls).toEqual([]);
  });

  it('a refusal while the file could no longer be read is UNKNOWN, never BAD_REQUEST', async () => {
    let sizes = [FILE.size, null];
    const { api } = fakeApi(async () => {
      throw new AppError('BAD_REQUEST', 'Falta el archivo.', {
        context: { method: 'POST', url: '/x', httpStatus: 400 },
      });
    });
    const { gateway } = gatewayOver(api, async () => sizes.shift() ?? null);

    await expect(
      gateway.uploadMedia('r1', voiceNote(), FILE),
    ).rejects.toMatchObject({ code: 'UNKNOWN' });

    sizes = [FILE.size, FILE.size];
    await expect(
      gateway.uploadMedia('r1', voiceNote(), FILE),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('a whole file the server refuses stays BAD_REQUEST: the report goes without it, with the notice', async () => {
    const phone = newPhone();
    await phone.store.save(entry('r1', '2026-12-01T12:00:00.000Z'));
    await phone.store.saveFile(
      'm1',
      'r1',
      phone.captureFile('m1', 'grande'),
      'audio/mp4',
    );
    await phone.store.update('r1', item => {
      item.media.push(voiceNote());
    });
    const { api } = fakeApi(async ({ path }) => {
      if (path.endsWith('/media')) {
        throw new AppError('BAD_REQUEST', undefined, {
          context: { method: 'POST', url: path, httpStatus: 413 },
        });
      }
      return null;
    });
    const gateway = createNativeGateway({
      api,
      sizeOfUri: uri => phone.files.sizeOfUri(uri),
      signal: new AbortController().signal,
      sentAs: OWNER,
    });

    const result = await syncOutbox(phone.store, gateway, OWNER);

    expect(result.sent).toBe(1);
    const [stored] = await phone.store.list();
    expect(stored.media[0]).toMatchObject({
      uploaded: true,
      skipped: SkipReason.TOO_LARGE,
    });
  });
});

describe('the gateway over the real client', () => {
  /** A token for `sub`, readable by the client. */
  function tokenOf(sub: string): string {
    const part = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${part({ alg: 'HS256' })}.${part({ sub })}.sig`;
  }

  function tokens(sub = OWNER): TokenSource {
    return {
      accessToken: async () => tokenOf(sub),
      refresh: async () => tokenOf(sub),
      epoch: () => 0,
    };
  }

  function json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }

  afterEach(() => {
    jest.useRealTimers();
  });

  it('a review that runs out of time is SERVER_ERROR and does not stop the queue', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-01T13:00:00.000Z') });
    const phone = newPhone();
    await phone.store.save(
      entry('r1', '2026-12-01T12:00:00.000Z', {
        residentText: 'Hoy éramos 4.',
        needsReview: true,
        review: null,
      }),
    );
    const posted: string[] = [];
    const fetchImpl = (async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/review')) {
        // The server never answers; only the phone's deadline ends the wait.
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new Error('aborted')),
          );
        });
      }
      if (url.endsWith('/publish')) posted.push(url);
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    const api = createOnsiteApi({
      baseUrl: 'https://onsite.test',
      tokens: tokens(),
      fetchImpl,
    });
    const gateway = createNativeGateway({
      api,
      sizeOfUri: uri => phone.files.sizeOfUri(uri),
      signal: new AbortController().signal,
      sentAs: OWNER,
    });

    const running = syncOutbox(phone.store, gateway, OWNER);
    await jest.advanceTimersByTimeAsync(REVIEW_REQUEST_TIMEOUT_MS);
    const result = await running;

    expect(result).toMatchObject({ sent: 1, stoppedBy: null });
    expect(posted).toEqual(['https://onsite.test/api/reports/r1/publish']);
    expect((await phone.store.list())[0].stage).toBe(SyncStage.DONE);
  });

  it('a session the server refused stays queued: UNAUTHORIZED is retry later, never REJECTED', async () => {
    const phone = newPhone();
    await phone.store.save(entry('r1', '2026-12-01T12:00:00.000Z'));
    const seen: string[] = [];
    const fetchImpl = (async (input: unknown) => {
      seen.push(String(input));
      return json(401, { status: 'UNAUTHORIZED' });
    }) as unknown as typeof fetch;
    const api = createOnsiteApi({
      baseUrl: 'https://onsite.test',
      tokens: tokens(),
      fetchImpl,
    });
    const gateway = createNativeGateway({
      api,
      sizeOfUri: uri => phone.files.sizeOfUri(uri),
      signal: new AbortController().signal,
      sentAs: OWNER,
    });

    const result = await syncOutbox(phone.store, gateway, OWNER);

    expect(result.stoppedBy).toBe('UNAUTHORIZED');
    // Sent once, renewed, replayed once: then it waits.
    expect(seen).toHaveLength(2);
    expect((await phone.store.list())[0].stage).toBe(SyncStage.PENDING);
  });
});
