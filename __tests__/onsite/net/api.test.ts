/**
 * @jest-environment node
 */
import { inspect } from 'node:util';
import { AppError } from '~/core/errors';
import {
  createOnsiteApi,
  HttpMethod,
  TokenSource,
  withDeadline,
} from '../../../src/onsite/net/api';

const BASE_URL = 'https://onsite.test';

interface Seen {
  url: string;
  init: RequestInit;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function headerOf(init: RequestInit, name: string): string | null {
  return new Headers(init.headers).get(name);
}

function setup(
  answers: Array<Response | (() => Promise<Response>)>,
  tokens?: Partial<TokenSource>,
) {
  const seen: Seen[] = [];
  const fetchImpl = jest.fn(
    async (input: unknown, init?: RequestInit): Promise<Response> => {
      seen.push({ url: String(input), init: init ?? {} });
      const next = answers.shift();
      if (!next) throw new Error('no answer left');
      return typeof next === 'function' ? next() : next;
    },
  );
  const source: TokenSource = {
    accessToken: jest.fn(async () => 'access-1'),
    refresh: jest.fn(async () => 'access-2'),
    epoch: () => 0,
    ...tokens,
  };
  const api = createOnsiteApi({
    baseUrl: BASE_URL,
    tokens: source,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  return { api, seen, source, fetchImpl };
}

describe('onsite api', () => {
  it('sends the bearer token and never cookies', async () => {
    const { api, seen } = setup([json(200, { ok: true })]);

    const result = await api.request<{ ok: boolean }>('/api/me', {
      timeoutMs: 1000,
      query: { page: 2 },
    });

    expect(result).toEqual({ ok: true });
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe(`${BASE_URL}/api/me?page=2`);
    expect(headerOf(seen[0].init, 'authorization')).toBe('Bearer access-1');
    expect(seen[0].init.method).toBe('GET');
  });

  it('no request carries a Cookie header', async () => {
    const { api, seen } = setup([json(200, {}), json(200, {})]);

    await api.request('/api/a', { timeoutMs: 1000 });
    await api.request('/api/b', {
      method: HttpMethod.POST,
      body: { a: 1 },
      timeoutMs: 1000,
    });

    expect(seen).toHaveLength(2);
    for (const { init } of seen) {
      expect(init.credentials).toBe('omit');
      expect(headerOf(init, 'cookie')).toBeNull();
    }
  });

  it('sends a JSON body for objects', async () => {
    const { api, seen } = setup([json(200, {})]);

    await api.request('/api/x', {
      method: HttpMethod.POST,
      body: { a: 1 },
      timeoutMs: 1000,
    });

    expect(seen[0].init.method).toBe('POST');
    expect(seen[0].init.body).toBe('{"a":1}');
  });

  it('a 401 refreshes once and repeats the call', async () => {
    const { api, seen, source } = setup([
      json(401, { status: 'UNAUTHORIZED' }),
      json(200, { ok: true }),
    ]);

    await expect(api.request('/api/me', { timeoutMs: 1000 })).resolves.toEqual({
      ok: true,
    });

    expect(source.refresh).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(2);
    expect(headerOf(seen[0].init, 'authorization')).toBe('Bearer access-1');
    expect(headerOf(seen[1].init, 'authorization')).toBe('Bearer access-2');
  });

  it('a second 401 ends as UNAUTHORIZED', async () => {
    const { api, seen, source } = setup([
      json(401, { status: 'UNAUTHORIZED' }),
      json(401, { status: 'UNAUTHORIZED' }),
      json(200, {}),
    ]);

    await expect(
      api.request('/api/me', { timeoutMs: 1000 }),
    ).rejects.toMatchObject({ name: 'AppError', code: 'UNAUTHORIZED' });

    expect(source.refresh).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(2);
  });

  it('a refresh that ends the session fails as UNAUTHORIZED without repeating', async () => {
    const { api, seen } = setup([json(401, {})], {
      refresh: jest.fn(async () => null),
    });

    await expect(
      api.request('/api/me', { timeoutMs: 1000 }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(seen).toHaveLength(1);
  });

  it('a refused 503 never refreshes', async () => {
    const { api, source } = setup([json(503, { status: 'NETWORK' })]);

    await expect(
      api.request('/api/me', { timeoutMs: 1000 }),
    ).rejects.toMatchObject({ code: 'NETWORK' });
    expect(source.refresh).not.toHaveBeenCalled();
  });

  it('without a token it fails as UNAUTHORIZED and calls nothing', async () => {
    const { api, fetchImpl, source } = setup([json(200, {})], {
      accessToken: jest.fn(async () => null),
    });

    await expect(
      api.request('/api/me', { timeoutMs: 1000 }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(source.refresh).not.toHaveBeenCalled();
  });

  it('a call that never settles ends at its deadline as NETWORK', async () => {
    jest.useFakeTimers();
    try {
      const { api } = setup([
        () =>
          new Promise<Response>(() => {
            // iOS: the platform never answers, not even to an abort.
          }),
      ]);
      const pending = api.request('/api/slow', { timeoutMs: 5000 });
      const outcome = pending.then(
        () => null,
        (err: unknown) => err,
      );

      await jest.advanceTimersByTimeAsync(5000);
      const err = await outcome;

      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe('NETWORK');
    } finally {
      jest.useRealTimers();
    }
  });

  it('a review that runs out of time ends as SERVER_ERROR with its own message', async () => {
    jest.useFakeTimers();
    try {
      const { api } = setup([() => new Promise<Response>(() => {})]);
      const outcome = api
        .request('/api/review', {
          timeoutMs: 45_000,
          timeoutCode: 'SERVER_ERROR',
          timeoutMessage: 'La revisión tardó demasiado.',
        })
        .then(
          () => null,
          (err: unknown) => err,
        );

      await jest.advanceTimersByTimeAsync(45_000);
      const err = await outcome;

      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe('SERVER_ERROR');
      expect((err as AppError).message).toBe('La revisión tardó demasiado.');
    } finally {
      jest.useRealTimers();
    }
  });

  it('an error body { status, message } arrives as that AppError', async () => {
    const { api } = setup([
      json(409, { status: 'CONFLICT', message: 'Ya estaba guardado.' }),
    ]);

    const err = await api
      .request('/api/reports', { timeoutMs: 1000 })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('CONFLICT');
    expect((err as AppError).message).toBe('Ya estaba guardado.');
  });

  it('a network failure arrives as NETWORK and never carries the token', async () => {
    const { api } = setup([
      () => Promise.reject(new TypeError('Network request failed')),
    ]);

    const err = (await api
      .request('/api/me', { timeoutMs: 1000 })
      .catch((e: unknown) => e)) as AppError;

    expect(err.code).toBe('NETWORK');
    expect(JSON.stringify([err.message, err.context])).not.toContain(
      'access-1',
    );
  });
});

describe('replaying after a 401', () => {
  it('replays with the current token, without refreshing, when another call already renewed', async () => {
    let current = 'access-1';
    const { api, seen, source } = setup(
      [json(401, {}), json(200, { ok: true })],
      {
        accessToken: jest.fn(async () => {
          const token = current;
          current = 'access-renewed'; // renewed by someone else while the call was in flight
          return token;
        }),
      },
    );

    await expect(api.request('/api/me', { timeoutMs: 1000 })).resolves.toEqual({
      ok: true,
    });

    expect(source.refresh).not.toHaveBeenCalled();
    expect(headerOf(seen[1].init, 'authorization')).toBe(
      'Bearer access-renewed',
    );
  });

  it('a FormData body is sent again whole after a 401', async () => {
    const { api, seen } = setup([json(401, {}), json(200, {})]);
    const form = new FormData();
    form.append('kind', 'photo');
    form.append('id', 'abc');

    await api.request('/api/media', {
      method: HttpMethod.POST,
      body: form,
      timeoutMs: 1000,
    });

    expect(seen).toHaveLength(2);
    for (const { init } of seen) {
      expect(init.body).toBeInstanceOf(FormData);
      const sent = init.body as FormData;
      expect(sent.get('kind')).toBe('photo');
      expect(sent.get('id')).toBe('abc');
    }
  });
});

describe('another person, a cancelled call', () => {
  it('a 401 after the person changed is UNAUTHORIZED: one send, no refresh, no replay', async () => {
    let epoch = 0;
    const { api, seen, source } = setup(
      [
        async () => {
          epoch = 1; // A signed out and B signed in while the upload was in flight
          return json(401, {});
        },
        json(200, {}),
      ],
      {
        epoch: () => epoch,
        accessToken: jest.fn(async () =>
          epoch === 0 ? 'access-A' : 'access-B',
        ),
      },
    );

    await expect(
      api.request('/api/upload', { timeoutMs: 1000 }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    expect(seen).toHaveLength(1);
    expect(headerOf(seen[0].init, 'authorization')).toBe('Bearer access-A');
    expect(source.refresh).not.toHaveBeenCalled();
  });

  it('a signal from the caller cancels the call as NETWORK', async () => {
    const { api } = setup([() => new Promise<Response>(() => {})]);
    const controller = new AbortController();

    const outcome = api
      .request('/api/upload', { timeoutMs: 60_000, signal: controller.signal })
      .then(
        () => null,
        (err: unknown) => err,
      );
    await Promise.resolve();
    controller.abort();

    expect(await outcome).toMatchObject({ code: 'NETWORK' });
  });

  it('a signal that is already aborted sends nothing', async () => {
    const { api, fetchImpl } = setup([json(200, {})]);
    const controller = new AbortController();
    controller.abort();

    await expect(
      api.request('/api/upload', {
        timeoutMs: 1000,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: 'NETWORK' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

const NOT_THEIR_SESSION =
  'La sesión de este teléfono no es de quien grabó el reporte: no se envía.';
const TOKEN_UNREADABLE =
  'Este teléfono no pudo leer de quién es la sesión: no se envía. Se intenta de nuevo.';

describe('a call sent as one person', () => {
  /** A token whose payload names `sub`; `n` only makes two tokens of the same person differ. */
  function tokenOf(sub: string, n = 1): string {
    const part = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${part({ alg: 'HS256' })}.${part({ sub, n })}.sig`;
  }

  it('goes out only with that person’s token, on the first send and on the replay', async () => {
    const { api, seen } = setup(
      [json(401, { status: 'UNAUTHORIZED' }), json(200, { ok: true })],
      {
        accessToken: jest.fn(async () => tokenOf('ana')),
        refresh: jest.fn(async () => tokenOf('ana', 2)),
      },
    );

    await expect(
      api.request('/api/reports', { timeoutMs: 1000, sentAs: 'ana' }),
    ).resolves.toEqual({ ok: true });

    expect(seen.map(({ init }) => headerOf(init, 'authorization'))).toEqual([
      `Bearer ${tokenOf('ana')}`,
      `Bearer ${tokenOf('ana', 2)}`,
    ]);
  });

  it('a token of someone else sends nothing and fails as UNAUTHORIZED', async () => {
    const { api, fetchImpl, source } = setup([json(200, {})], {
      accessToken: jest.fn(async () => tokenOf('beto')),
    });

    await expect(
      api.request('/api/reports', { timeoutMs: 1000, sentAs: 'ana' }),
    ).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      message: NOT_THEIR_SESSION,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(source.refresh).not.toHaveBeenCalled();
  });

  it('a renewal that brings someone else’s token is not replayed', async () => {
    const { api, seen } = setup(
      [json(401, { status: 'UNAUTHORIZED' }), json(200, {})],
      {
        accessToken: jest.fn(async () => tokenOf('ana')),
        refresh: jest.fn(async () => tokenOf('beto')),
      },
    );

    await expect(
      api.request('/api/reports', { timeoutMs: 1000, sentAs: 'ana' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    expect(seen).toHaveLength(1);
  });

  it.each([
    ['not a token at all', () => 'not-a-jwt'],
    [
      'a token that names nobody',
      () =>
        `e30.${Buffer.from(JSON.stringify({ n: 1 })).toString('base64url')}.sig`,
    ],
  ])(
    'a token the phone cannot read (%s) is not sent, and says so — never "someone else\'s"',
    async (_, token) => {
      const { api, fetchImpl } = setup([json(200, {})], {
        accessToken: jest.fn(async () => token()),
      });

      const failure = api.request('/api/reports', {
        timeoutMs: 1000,
        sentAs: 'ana',
      });

      // UNAUTHORIZED: retry later, and the run stops at any step.
      await expect(failure).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
        message: TOKEN_UNREADABLE,
      });
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it('a phone that cannot decode a token at all (no atob) sends nothing, with the same words', async () => {
    const atob = globalThis.atob;
    // @ts-expect-error -- a Hermes build without atob.
    delete globalThis.atob;
    try {
      const { api, fetchImpl } = setup([json(200, {})], {
        accessToken: jest.fn(async () => tokenOf('ana')),
      });
      await expect(
        api.request('/api/reports', { timeoutMs: 1000, sentAs: 'ana' }),
      ).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
        message: TOKEN_UNREADABLE,
      });
      expect(fetchImpl).not.toHaveBeenCalled();
    } finally {
      globalThis.atob = atob;
    }
  });
});

describe('what an error carries', () => {
  it('never keeps the request: no cause, no token in what gets logged', async () => {
    const { api } = setup([
      json(401, {}),
      json(500, { status: 'SERVER_ERROR' }),
    ]);

    const err = (await api
      .request('/api/me', {
        method: HttpMethod.POST,
        body: { a: 1 },
        timeoutMs: 1000,
      })
      .catch((e: unknown) => e)) as AppError;

    expect(err.code).toBe('SERVER_ERROR');
    expect(err.cause).toBeUndefined();
    const printed = inspect(err, { depth: 10 });
    expect(printed).not.toContain('access-1');
    expect(printed).not.toContain('access-2');
    expect(printed).not.toContain('Bearer');
  });
});

describe('a call answered with its status and headers', () => {
  it('gives the status, the headers and the body, and sends the caller’s headers', async () => {
    const { api, seen } = setup([
      new Response(JSON.stringify([{ id: 'a' }]), {
        status: 200,
        headers: { 'content-type': 'application/json', etag: '"v2"' },
      }),
    ]);

    const answer = await api.requestRaw<unknown>('/api/presence/farms', {
      headers: { 'If-None-Match': '"v1"' },
      timeoutMs: 1000,
    });

    expect(answer.status).toBe(200);
    expect(answer.headers.get('etag')).toBe('"v2"');
    expect(answer.body).toEqual([{ id: 'a' }]);
    expect(headerOf(seen[0].init, 'if-none-match')).toBe('"v1"');
    expect(headerOf(seen[0].init, 'authorization')).toBe('Bearer access-1');
  });

  it('a 304 is an answer, not an error, and has no body', async () => {
    const { api } = setup([new Response(null, { status: 304 })]);

    const answer = await api.requestRaw<unknown>('/api/presence/farms', {
      headers: { 'If-None-Match': '"v1"' },
      timeoutMs: 1000,
    });

    expect(answer.status).toBe(304);
    expect(answer.body).toBeUndefined();
  });

  it('a caller’s header can never replace the bearer token', async () => {
    const { api, seen } = setup([json(200, {})]);

    await api.requestRaw('/api/x', {
      headers: { Authorization: 'Bearer someone-else', authorization: 'x' },
      timeoutMs: 1000,
    });

    expect(headerOf(seen[0].init, 'authorization')).toBe('Bearer access-1');
  });

  it('keeps the renewal and the refusals of a plain call', async () => {
    const { api, seen } = setup([
      json(401, { status: 'UNAUTHORIZED' }),
      json(200, { ok: true }),
      json(403, { status: 'FORBIDDEN', message: 'No registra ingresos.' }),
    ]);

    const renewed = await api.requestRaw('/api/a', { timeoutMs: 1000 });
    expect(renewed.status).toBe(200);
    expect(headerOf(seen[1].init, 'authorization')).toBe('Bearer access-2');

    await expect(
      api.requestRaw('/api/b', { timeoutMs: 1000 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', message: 'No registra ingresos.' });
  });
});

describe('withDeadline', () => {
  it('aborts the work and rejects with onTimeout at the deadline', async () => {
    jest.useFakeTimers();
    try {
      let signal: AbortSignal | undefined;
      const outcome = withDeadline(
        s => {
          signal = s;
          return new Promise<string>(() => {});
        },
        100,
        () => new AppError('NETWORK', 'late'),
      ).then(
        () => null,
        (err: unknown) => err,
      );

      await jest.advanceTimersByTimeAsync(100);

      expect(((await outcome) as AppError).message).toBe('late');
      expect(signal?.aborted).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('returns the result and leaves no timer behind when the work is faster', async () => {
    jest.useFakeTimers();
    try {
      const result = await withDeadline(
        async () => 'done',
        100,
        () => new AppError('NETWORK'),
      );

      expect(result).toBe('done');
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});
