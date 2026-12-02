/**
 * @jest-environment node
 */
import { AppError } from '~/core/errors';
import { HttpMethod } from '../../../src/onsite/net/api';
import type {
  OnsiteApi,
  OnsiteRequest,
  OnsiteResponse,
} from '../../../src/onsite/net/api';
import { PRESENCE_MAX_EVENTS_PER_REQUEST } from '~/features/presence/rules';
import {
  PresenceEventSchema,
  PresenceEventsRequestSchema,
} from '~/features/presence/schemas';
import { PresenceKind, PresenceOutcome } from '~/features/presence/types';
import {
  CatalogAnswerKind,
  createPresenceGateway,
} from '../../../src/onsite/presence/gateway';
import type { QueuedPresenceEvent } from '../../../src/onsite/presence/presence-store';

interface Call {
  path: string;
  init: OnsiteRequest;
  raw: boolean;
}

/** The client as the gateway sees it: what it was asked, and a scripted answer. */
function fakeApi(answer: (call: Call) => Promise<OnsiteResponse<unknown>>) {
  const calls: Call[] = [];
  const api: OnsiteApi = {
    async request<T>(path: string, init: OnsiteRequest): Promise<T> {
      const call = { path, init, raw: false };
      calls.push(call);
      return (await answer(call)).body as T;
    },
    async requestRaw<T>(
      path: string,
      init: OnsiteRequest,
    ): Promise<OnsiteResponse<T>> {
      const call = { path, init, raw: true };
      calls.push(call);
      return (await answer(call)) as OnsiteResponse<T>;
    },
  };
  return { api, calls };
}

function ok(body: unknown, headers: Record<string, string> = {}) {
  return async (): Promise<OnsiteResponse<unknown>> => ({
    status: 200,
    headers: new Headers(headers),
    body,
  });
}

const RUN = { signal: new AbortController().signal, sentAs: 'ana' };
const NOW = new Date('2026-12-02T15:00:00.000Z');

const FARM = {
  id: '10000000-0000-0000-0000-000000000001',
  code: '0054',
  name: 'Magangué Occidente',
  site: { latitude: 9.24, longitude: -74.75 },
  radiusM: 300,
};

function event(
  overrides: Partial<QueuedPresenceEvent> = {},
): QueuedPresenceEvent {
  return {
    id: '5f2b1c0d-9e8f-4a7b-8c6d-5e4f3a2b1c0d',
    farmId: FARM.id,
    kind: PresenceKind.ARRIVAL,
    occurredAt: '2026-12-02T14:40:00.000Z',
    ownerId: 'ana',
    radiusM: 300,
    mocked: false,
    elapsedMs: 120_000,
    bootCount: 7,
    autoTime: true,
    exitObserved: null,
    ...overrides,
  };
}

function gatewayOver(api: OnsiteApi) {
  return createPresenceGateway({
    api,
    ...RUN,
    deviceId: '9d6f5a4b-3c2d-4e1f-8a0b-9c8d7e6f5a4b',
    now: () => NOW,
  });
}

describe('the catalog', () => {
  it('asks for it as the person, conditionally, and keeps only id, code, point and radius', async () => {
    const { api, calls } = fakeApi(
      ok([FARM, { ...FARM, id: 'b', code: '0071', name: null, radiusM: 450 }], {
        etag: '"v2"',
      }),
    );

    const answer = await gatewayOver(api).farms('"v1"');

    expect(calls).toHaveLength(1);
    expect(calls[0].raw).toBe(true);
    expect(calls[0].path).toBe('/api/presence/farms');
    expect(calls[0].init.method ?? HttpMethod.GET).toBe(HttpMethod.GET);
    expect(calls[0].init.headers).toEqual({ 'If-None-Match': '"v1"' });
    expect(calls[0].init.sentAs).toBe('ana');
    expect(calls[0].init.signal).toBe(RUN.signal);
    expect(answer).toEqual({
      kind: CatalogAnswerKind.CHANGED,
      etag: '"v2"',
      farms: [
        {
          id: FARM.id,
          code: '0054',
          site: { latitude: 9.24, longitude: -74.75 },
          radiusM: 300,
        },
        {
          id: 'b',
          code: '0071',
          site: { latitude: 9.24, longitude: -74.75 },
          radiusM: 450,
        },
      ],
    });
    // No name is kept: the record does not need it.
    expect(JSON.stringify(answer)).not.toContain('Magangué');
  });

  it('without a version it asks plainly', async () => {
    const { api, calls } = fakeApi(ok([]));
    await gatewayOver(api).farms(null);
    expect(calls[0].init.headers).toEqual({});
  });

  it('a 304 is «unchanged»', async () => {
    const { api } = fakeApi(async () => ({
      status: 304,
      headers: new Headers(),
      body: undefined,
    }));
    expect(await gatewayOver(api).farms('"v1"')).toEqual({
      kind: CatalogAnswerKind.UNCHANGED,
    });
  });

  it('a farm it cannot read is left out; the rest are kept', async () => {
    const { api } = fakeApi(
      ok([
        FARM,
        { ...FARM, id: 'x', site: null },
        { ...FARM, id: 'y', site: { latitude: '9', longitude: -74 } },
        { ...FARM, id: 'z', radiusM: 'grande' },
        { id: 'w' },
        'granja',
        null,
        { ...FARM, id: 7 },
      ]),
    );
    const answer = await gatewayOver(api).farms(null);
    expect(answer.kind).toBe(CatalogAnswerKind.CHANGED);
    expect(
      answer.kind === CatalogAnswerKind.CHANGED &&
        answer.farms.map(farm => farm.id),
    ).toEqual([FARM.id]);
  });

  it('an answer that is not a list is a server error, to try again later', async () => {
    for (const body of [{ farms: [] }, 'x', null, undefined]) {
      const { api } = fakeApi(ok(body));
      await expect(gatewayOver(api).farms(null)).rejects.toMatchObject({
        code: 'SERVER_ERROR',
      });
    }
  });

  it('a refusal arrives as the client gave it', async () => {
    const { api } = fakeApi(async () => {
      throw new AppError('FORBIDDEN');
    });
    await expect(gatewayOver(api).farms(null)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});

describe('the facts', () => {
  it('sends each fact in the contract’s words, as the person, with the phone’s time — and nothing of a position', async () => {
    const { api, calls } = fakeApi(
      ok({
        results: [
          { id: 'e1', outcome: 'guardado' },
          { id: 'e2', outcome: 'repetido' },
        ],
      }),
    );

    const outcomes = await gatewayOver(api).sendEvents([
      event({ id: 'e1' }),
      event({
        id: 'e2',
        kind: PresenceKind.DEPARTURE,
        radiusM: null,
        mocked: null,
        elapsedMs: null,
        bootCount: null,
        autoTime: null,
        exitObserved: false,
      }),
    ]);

    expect(outcomes).toEqual([
      PresenceOutcome.STORED,
      PresenceOutcome.DUPLICATE,
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0].path).toBe('/api/presence/events');
    expect(calls[0].init.method).toBe(HttpMethod.POST);
    expect(calls[0].init.sentAs).toBe('ana');
    expect(calls[0].init.signal).toBe(RUN.signal);
    expect(calls[0].init.body).toEqual({
      clientNow: '2026-12-02T15:00:00.000Z',
      events: [
        {
          id: 'e1',
          accountId: 'ana',
          projectId: FARM.id,
          kind: 'llegada',
          occurredAt: '2026-12-02T14:40:00.000Z',
          deviceId: '9d6f5a4b-3c2d-4e1f-8a0b-9c8d7e6f5a4b',
          radiusM: 300,
          mocked: false,
          elapsedMs: 120_000,
          bootCount: 7,
          autoTime: true,
        },
        {
          id: 'e2',
          accountId: 'ana',
          projectId: FARM.id,
          kind: 'salida',
          occurredAt: '2026-12-02T14:40:00.000Z',
          deviceId: '9d6f5a4b-3c2d-4e1f-8a0b-9c8d7e6f5a4b',
          radiusM: null,
          mocked: null,
          elapsedMs: null,
          bootCount: null,
          autoTime: null,
          exitObserved: false,
        },
      ],
    });
    // Never on an arrival (contract v3).
    expect(
      (calls[0].init.body as { events: Array<Record<string, unknown>> }).events[0],
    ).not.toHaveProperty('exitObserved');
    expect(JSON.stringify(calls[0].init.body)).not.toMatch(
      /latitude|longitude|accuracy|distance/,
    );
  });

  it('what it sends is what the server’s own schema reads, field for field (accountId, exitObserved and the signals included)', async () => {
    const owner = '3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
    const { api, calls } = fakeApi(
      ok({
        results: [
          { id: null, outcome: 'guardado' },
          { id: null, outcome: 'guardado' },
          { id: null, outcome: 'guardado' },
        ],
      }),
    );
    await createPresenceGateway({
      api,
      signal: RUN.signal,
      sentAs: owner,
      deviceId: '9d6f5a4b-3c2d-4e1f-8a0b-9c8d7e6f5a4b',
      now: () => NOW,
    }).sendEvents([
      event({ id: '1a2b3c4d-0000-4000-8000-000000000001', ownerId: owner }),
      event({
        id: '1a2b3c4d-0000-4000-8000-000000000002',
        ownerId: owner,
        kind: PresenceKind.DEPARTURE,
        exitObserved: true,
      }),
      event({
        id: '1a2b3c4d-0000-4000-8000-000000000003',
        ownerId: owner,
        kind: PresenceKind.DEPARTURE,
        exitObserved: false,
        radiusM: null,
        mocked: null,
        elapsedMs: null,
        bootCount: null,
        autoTime: null,
      }),
    ]);
    const body = calls[0].init.body as {
      clientNow: string;
      events: Array<Record<string, unknown>>;
    };
    const batch = PresenceEventsRequestSchema.parse(body);
    expect(batch.clientNow).toBe(body.clientNow);
    for (const sent of body.events) {
      // Nothing dropped as unreadable, nothing changed: an arrival's missing `exitObserved` reads as empty.
      expect(PresenceEventSchema.parse(sent)).toEqual({
        ...sent,
        exitObserved: sent.exitObserved ?? null,
      });
    }
    expect(body.events.map(sent => [sent.accountId, sent.exitObserved])).toEqual([
      [owner, undefined],
      [owner, true],
      [owner, false],
    ]);
  });

  it('every outcome the contract names is read; one it does not is still final', async () => {
    const wire = [
      'guardado',
      'repetido',
      'invalido',
      'antiguo',
      'sin_terminos',
      'granja_desconocida',
      'tope_diario',
      'cuenta_distinta',
      'algo_nuevo',
    ];
    const { api } = fakeApi(
      ok({ results: wire.map((outcome, i) => ({ id: `e${i}`, outcome })) }),
    );
    const outcomes = await gatewayOver(api).sendEvents(
      wire.map((_, i) => event({ id: `e${i}` })),
    );
    expect(outcomes).toEqual([
      PresenceOutcome.STORED,
      PresenceOutcome.DUPLICATE,
      PresenceOutcome.INVALID,
      PresenceOutcome.TOO_OLD,
      PresenceOutcome.NO_TERMS,
      PresenceOutcome.UNKNOWN_FARM,
      PresenceOutcome.DAILY_CAP,
      PresenceOutcome.OTHER_ACCOUNT,
      null,
    ]);
  });

  it('an answer that does not line up with what was sent is a server error: nothing is final', async () => {
    for (const body of [
      { results: [{ id: 'e1', outcome: 'guardado' }] },
      { results: 'ok' },
      { ok: true },
      null,
      { results: [{ id: 'e1', outcome: 'guardado' }, { id: 'e2' }] },
      // Another fact named in a place: the answer cannot be matched up.
      {
        results: [
          { id: 'e2', outcome: 'guardado' },
          { id: 'e1', outcome: 'guardado' },
        ],
      },
    ]) {
      const { api } = fakeApi(ok(body));
      await expect(
        gatewayOver(api).sendEvents([
          event({ id: 'e1' }),
          event({ id: 'e2' }),
        ]),
      ).rejects.toMatchObject({ code: 'SERVER_ERROR' });
    }
  });

  it('a departure says exactly true only when its exit was seen; otherwise false', async () => {
    const { api, calls } = fakeApi(
      ok({
        results: [
          { id: 'e1', outcome: 'guardado' },
          { id: 'e2', outcome: 'guardado' },
        ],
      }),
    );
    await gatewayOver(api).sendEvents([
      event({ id: 'e1', kind: PresenceKind.DEPARTURE, exitObserved: true }),
      event({ id: 'e2', kind: PresenceKind.DEPARTURE, exitObserved: null }),
    ]);
    const sent = (calls[0].init.body as { events: Array<Record<string, unknown>> }).events;
    expect(sent.map(item => item.exitObserved)).toEqual([true, false]);
  });

  it('a fact whose id the server could not read is matched by its place', async () => {
    const { api } = fakeApi(
      ok({
        results: [
          { id: null, outcome: 'invalido' },
          { id: 'e2', outcome: 'guardado' },
        ],
      }),
    );
    expect(
      await gatewayOver(api).sendEvents([event({ id: 'e1' }), event({ id: 'e2' })]),
    ).toEqual([PresenceOutcome.INVALID, PresenceOutcome.STORED]);
  });

  it('one batch, one account: a fact of someone else never goes with this session', async () => {
    const { api, calls } = fakeApi(ok({ results: [] }));
    await expect(
      gatewayOver(api).sendEvents([event({ ownerId: 'beto' })]),
    ).rejects.toThrow(RangeError);
    expect(calls).toEqual([]);
  });

  it('never sends more than the server takes, nor an empty batch', async () => {
    const { api, calls } = fakeApi(ok({ results: [] }));
    await expect(gatewayOver(api).sendEvents([])).rejects.toThrow(RangeError);
    await expect(
      gatewayOver(api).sendEvents(
        Array.from({ length: PRESENCE_MAX_EVENTS_PER_REQUEST + 1 }, (_, i) =>
          event({ id: `e${i}` }),
        ),
      ),
    ).rejects.toThrow(RangeError);
    expect(calls).toEqual([]);
    expect(PRESENCE_MAX_EVENTS_PER_REQUEST).toBe(50);
  });
});
