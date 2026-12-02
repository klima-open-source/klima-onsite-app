/**
 * @jest-environment node
 */
import { AppError } from '~/core/errors';
import { BlockerStatus, VarianceReason } from '~/features/reports/types';
import type { OnsiteApi, OnsiteRequest } from '../../../src/onsite/net/api';
import { fetchMyRequests } from '../../../src/onsite/notices/requests-gateway';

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

const WIRE = {
  id: 'b1',
  description: 'Falta cable de 35 mm',
  category: 'materiales',
  status: 'cerrado',
  openedAt: '2026-12-01T12:10:00.123456+00:00',
  closedAt: '2026-12-02T22:00:00+00:00',
  closedByName: 'Ana Residente',
};

describe('«Lo que pediste» on the wire', () => {
  it('asks for the first page, as the person and only as her', async () => {
    const { api, calls } = fakeApi({ items: [], hasMore: false });
    await fetchMyRequests(api, 'ana');
    expect(calls).toEqual([
      {
        path: '/api/blockers/mine',
        init: expect.objectContaining({
          query: { page: 1 },
          sentAs: 'ana',
          timeoutMs: expect.any(Number),
        }),
      },
    ]);
  });

  it('reads each item into the app’s own type, its instants as the phone can read them', async () => {
    const { api } = fakeApi({ items: [WIRE], hasMore: true });
    await expect(fetchMyRequests(api, 'ana')).resolves.toEqual([
      {
        id: 'b1',
        description: 'Falta cable de 35 mm',
        category: VarianceReason.MATERIALS,
        status: BlockerStatus.CLOSED,
        openedAt: '2026-12-01T12:10:00.123Z',
        closedAt: '2026-12-02T22:00:00.000Z',
        closedByName: 'Ana Residente',
      },
    ]);
  });

  it('an item it cannot read is left out, never the others; an unknown reason reads as «Otro»', async () => {
    const { api } = fakeApi({
      items: [
        { ...WIRE, id: 'b1', status: 'en_revision' },
        { ...WIRE, id: 'b2', openedAt: 'ayer' },
        { ...WIRE, id: 'b3', category: 'nueva_categoria' },
        null,
        { ...WIRE, id: 'b4', closedAt: null, closedByName: null, status: 'abierto' },
      ],
      hasMore: false,
    });
    const items = await fetchMyRequests(api, 'ana');
    expect(items.map(item => [item.id, item.category, item.status])).toEqual([
      ['b3', VarianceReason.OTHER, BlockerStatus.CLOSED],
      ['b4', VarianceReason.MATERIALS, BlockerStatus.OPEN],
    ]);
  });

  it.each([[[]], [null], ['texto'], [{ items: 'x', hasMore: false }]])(
    'an answer that is not a page is an error, not an empty list (%j)',
    async body => {
      const { api } = fakeApi(body);
      await expect(fetchMyRequests(api, 'ana')).rejects.toBeInstanceOf(
        AppError,
      );
    },
  );
});
