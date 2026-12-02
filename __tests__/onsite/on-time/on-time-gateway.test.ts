/**
 * @jest-environment node
 */
import { AppError } from '~/core/errors';
import type { OnsiteApi, OnsiteRequest } from '../../../src/onsite/net/api';
import { fetchMyOnTime } from '../../../src/onsite/on-time/on-time-gateway';

function fakeApi(body: unknown) {
  const calls: Array<{ path: string; init: OnsiteRequest }> = [];
  const api: OnsiteApi = {
    async request<T>(path: string, init: OnsiteRequest): Promise<T> {
      calls.push({ path, init });
      return body as T;
    },
    async requestRaw() {
      throw new Error('not used');
    },
  };
  return { api, calls };
}

describe('«Reportes a tiempo» on the wire', () => {
  it('asks for this month’s count, as the person and only as her: no month, no one else named', async () => {
    const { api, calls } = fakeApi({
      month: '2026-12',
      onTime: 38,
      expected: 40,
    });
    await fetchMyOnTime(api, 'ana');
    expect(calls).toEqual([
      {
        path: '/api/reports/on-time/mine',
        init: { sentAs: 'ana', timeoutMs: expect.any(Number) },
      },
    ]);
  });

  it('reads the answer into the app’s own type', async () => {
    const { api } = fakeApi({
      month: '2026-12',
      onTime: 38,
      expected: 40,
      extra: 'ignored',
    });
    await expect(fetchMyOnTime(api, 'ana')).resolves.toEqual({
      month: '2026-12',
      onTime: 38,
      expected: 40,
    });
  });

  it.each([
    ['no month', { onTime: 1, expected: 2 }],
    ['a month that is not one', { month: '2026-13', onTime: 1, expected: 2 }],
    ['a negative count', { month: '2026-12', onTime: -1, expected: 2 }],
    [
      'a count that is not whole',
      { month: '2026-12', onTime: 1.5, expected: 2 },
    ],
    [
      'more on time than expected',
      { month: '2026-12', onTime: 3, expected: 2 },
    ],
    ['not an object', [38, 40]],
  ])(
    'refuses %s: never a number the server did not give',
    async (_case, body) => {
      const { api } = fakeApi(body);
      await expect(fetchMyOnTime(api, 'ana')).rejects.toEqual(
        expect.objectContaining({ code: 'SERVER_ERROR' }),
      );
      await expect(fetchMyOnTime(api, 'ana')).rejects.toBeInstanceOf(AppError);
    },
  );

  it('without signal, it rejects as the client did', async () => {
    const api: OnsiteApi = {
      request: () => Promise.reject(new AppError('NETWORK')),
      requestRaw: () => Promise.reject(new Error('not used')),
    };
    await expect(fetchMyOnTime(api, 'ana')).rejects.toEqual(
      expect.objectContaining({ code: 'NETWORK' }),
    );
  });
});
