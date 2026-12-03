/**
 * @jest-environment node
 */
import { AppError } from '~/core/errors';
import { InventoryEndpoint } from '~/features/inventory/rules';
import {
  createDictationGateway,
  createInventoryApi,
} from '../../../src/onsite/inventory/dictation-gateway';
import type { QueuedDictation } from '../../../src/onsite/inventory/dictation-queue';
import type { OnsiteApi } from '../../../src/onsite/net/api';
import { installReactNativeFormData } from '../../../test-support/klima-server';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));
installReactNativeFormData();

const DICTATION: QueuedDictation = {
  id: 'd1',
  ownerId: 'ana',
  spokenAt: '2026-12-03T12:00:00.000Z',
  relPath: 'onsite/media/d1.m4a',
  mime: 'audio/mp4',
  size: 100,
  refusal: null,
};
const FILE = { uri: 'file:///docs/onsite/media/d1.m4a', mime: 'audio/mp4', size: 100 };

function fakeApi(answer: unknown = undefined) {
  const request = jest.fn(async (..._args: unknown[]) => answer);
  return { api: { request } as unknown as OnsiteApi, request };
}

describe('sending one dictation', () => {
  function gateway(api: OnsiteApi, sizeOfUri: (uri: string) => Promise<number | null> = async () => 100) {
    return createDictationGateway({ api, sizeOfUri, signal: new AbortController().signal, sentAs: 'ana' });
  }

  it('sends its id, when it was said and the file, as the person the run is for', async () => {
    const { api, request } = fakeApi();

    await gateway(api).uploadDictation(DICTATION, FILE);

    const [path, init] = request.mock.calls[0] as [string, { method: string; sentAs: string; body: { getParts(): Array<{ fieldName: string; string?: string; uri?: string; type?: string }> } }];
    expect(path).toBe(InventoryEndpoint.DICTATIONS);
    expect(init.method).toBe('POST');
    expect(init.sentAs).toBe('ana');
    const parts = init.body.getParts();
    expect(parts.find(part => part.fieldName === 'id')?.string).toBe('d1');
    expect(parts.find(part => part.fieldName === 'spokenAt')?.string).toBe('2026-12-03T12:00:00.000Z');
    expect(parts.find(part => part.fieldName === 'clientNow')?.string).toMatch(/^\d{4}-/);
    expect(parts.find(part => part.fieldName === 'file')).toMatchObject({ uri: FILE.uri, type: 'audio/mp4' });
  });

  it('waits for the server to read it: more than an upload alone', async () => {
    const { api, request } = fakeApi();

    await gateway(api).uploadDictation(DICTATION, FILE);

    expect((request.mock.calls[0]?.[1] as { timeoutMs: number }).timeoutMs).toBeGreaterThan(240_000 + 100_000);
  });

  it('a file that is not whole on the disk is retried, never sent: that is the phone’s doing', async () => {
    const { api, request } = fakeApi();

    await expect(gateway(api, async () => 40).uploadDictation(DICTATION, FILE)).rejects.toMatchObject({ code: 'UNKNOWN' });
    await expect(gateway(api, async () => null).uploadDictation(DICTATION, FILE)).rejects.toMatchObject({ code: 'UNKNOWN' });
    expect(request).not.toHaveBeenCalled();
  });

  it('a refusal of a file that turns out not to be whole is the phone’s, not the recording’s', async () => {
    const request = jest.fn(async () => {
      throw new AppError('BAD_REQUEST');
    });
    let calls = 0;
    const sizeOfUri = async () => (calls++ === 0 ? 100 : 0);

    await expect(gateway({ request } as unknown as OnsiteApi, sizeOfUri).uploadDictation(DICTATION, FILE)).rejects.toMatchObject({
      code: 'UNKNOWN',
    });
  });

  it('any other failure goes up as it is', async () => {
    const request = jest.fn(async () => {
      throw new AppError('SERVER_ERROR');
    });

    await expect(gateway({ request } as unknown as OnsiteApi).uploadDictation(DICTATION, FILE)).rejects.toMatchObject({
      code: 'SERVER_ERROR',
    });
  });
});

describe('what the screens ask', () => {
  const MOVEMENT = {
    id: 'm1',
    kind: 'entrada',
    adjustDirection: null,
    itemName: 'paneles',
    itemKey: 'panel',
    quantity: null,
    unit: 'unidad',
    unitOther: null,
    place: null,
    note: null,
    status: 'propuesto',
    spokenAt: '2026-12-03T12:00:00.000Z',
    confirmedAt: null,
  };

  it('reads the proposals as the person, with a quantity that may be missing', async () => {
    const { api, request } = fakeApi({ proposals: [MOVEMENT], unreadDictations: 1, unreadableDictations: 2 });

    const answer = await createInventoryApi(api).fetchProposals('ana');

    expect(answer.proposals[0]?.quantity).toBeNull();
    expect(answer.unreadDictations).toBe(1);
    expect(answer.unreadableDictations).toBe(2);
    expect(request).toHaveBeenCalledWith(InventoryEndpoint.PROPOSALS, expect.objectContaining({ sentAs: 'ana' }));
  });

  it('an answer that is not the agreed shape is a server error, never half-shown', async () => {
    const { api } = fakeApi({ proposals: [{ ...MOVEMENT, kind: 'prestamo' }], unreadDictations: 0, unreadableDictations: 0 });
    await expect(createInventoryApi(api).fetchProposals('ana')).rejects.toMatchObject({ code: 'SERVER_ERROR' });

    const { api: other } = fakeApi({ items: 'nada', hasMore: false });
    await expect(createInventoryApi(other).fetchToday('ana', 0)).rejects.toMatchObject({ code: 'SERVER_ERROR' });
  });

  it('asks a page of the day and of the stock at an offset, as the person', async () => {
    const { api, request } = fakeApi({ items: [], hasMore: false });
    const inventory = createInventoryApi(api);

    await inventory.fetchToday('ana', 30);
    await inventory.fetchBalances('ana', 60);

    expect(request).toHaveBeenNthCalledWith(1, InventoryEndpoint.MOVEMENTS, expect.objectContaining({ query: { limit: 30, offset: 30 }, sentAs: 'ana' }));
    expect(request).toHaveBeenNthCalledWith(2, InventoryEndpoint.BALANCES, expect.objectContaining({ query: { limit: 30, offset: 60 }, sentAs: 'ana' }));
  });

  it('saves with a POST of what she kept and discarded, as the person', async () => {
    const { api, request } = fakeApi();
    const confirmation = { confirm: [], discard: ['60000000-0000-4000-8000-000000000001'] };

    await createInventoryApi(api).confirm('ana', confirmation);

    expect(request).toHaveBeenCalledWith(
      InventoryEndpoint.CONFIRMATIONS,
      expect.objectContaining({ method: 'POST', body: confirmation, sentAs: 'ana' }),
    );
  });
});
