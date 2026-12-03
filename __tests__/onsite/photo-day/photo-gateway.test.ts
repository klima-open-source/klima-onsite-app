/**
 * @jest-environment node
 */
import { AppError } from '~/core/errors';
import { PhotoFraming } from '~/features/fotograma/types';
import type { OnsiteApi } from '../../../src/onsite/net/api';
import {
  createFrameGateway,
  createPhotoDayApi,
} from '../../../src/onsite/photo-day/photo-gateway';
import type { QueuedFrame } from '../../../src/onsite/photo-day/frames-queue';
import { installReactNativeFormData } from '../../../test-support/klima-server';

installReactNativeFormData();

const FRAME: QueuedFrame = {
  id: '40000000-0000-4000-8000-000000000001',
  ownerId: 'ana',
  projectId: 'obra',
  pointId: '30000000-0000-4000-8000-000000000001',
  framing: PhotoFraming.DIFFERENT,
  capturedAt: '2026-12-03T12:00:00.000Z',
  capturedOn: '2026-12-03',
  useAsReference: false,
  refusal: null,
  relPath: 'onsite/media/f.jpg',
  mime: 'image/jpeg',
  size: 500,
};
const FILE = { uri: 'file:///docs/onsite/media/f.jpg', mime: 'image/jpeg', size: 500 };

function fakeApi(answer: unknown = null) {
  const request = jest.fn(async () => answer);
  return { api: { request, requestRaw: jest.fn() } as unknown as OnsiteApi, request };
}

describe('sending one frame', () => {
  it('goes to its point as the person it is for, with only the fields the server reads', async () => {
    const { api, request } = fakeApi();
    const gateway = createFrameGateway({
      api,
      sizeOfUri: async () => 500,
      signal: new AbortController().signal,
      sentAs: 'ana',
    });

    await gateway.uploadFrame(FRAME, FILE);

    const [path, init] = request.mock.calls[0] as unknown as [
      string,
      { method: string; sentAs: string; body: { getParts(): Array<{ fieldName: string }> } },
    ];
    expect(path).toBe(`/api/photo-points/${FRAME.pointId}/frames`);
    expect(init.method).toBe('POST');
    // The client refuses a token that is not hers: `sentAs` is what it checks.
    expect(init.sentAs).toBe('ana');
    const fields = init.body.getParts().map(part => part.fieldName);
    expect(fields.sort()).toEqual(['capturedAt', 'clientNow', 'file', 'framing', 'id']);
    // No position, in any form.
    expect(fields.join(' ')).not.toMatch(/lat|lon|location|gps/i);
  });

  it('says so when the resident asked for it to be the reference, and only then', async () => {
    const { api, request } = fakeApi();
    const gateway = createFrameGateway({
      api,
      sizeOfUri: async () => 500,
      signal: new AbortController().signal,
      sentAs: 'ana',
    });

    await gateway.uploadFrame({ ...FRAME, useAsReference: true }, FILE);
    await gateway.uploadFrame(FRAME, FILE);

    const fieldsOf = (call: number) =>
      (request.mock.calls[call] as unknown as [string, { body: { getParts(): Array<{ fieldName: string }> } }])[1].body
        .getParts()
        .map(part => part.fieldName);
    expect(fieldsOf(0)).toContain('useAsReference');
    expect(fieldsOf(1)).not.toContain('useAsReference');
  });

  it('a file the phone no longer has is retry later, never a refusal', async () => {
    const { api, request } = fakeApi();
    const gateway = createFrameGateway({
      api,
      sizeOfUri: async () => null,
      signal: new AbortController().signal,
      sentAs: 'ana',
    });

    await expect(gateway.uploadFrame(FRAME, FILE)).rejects.toMatchObject({ code: 'UNKNOWN' });
    expect(request).not.toHaveBeenCalled();
  });

  it('a 400 about a file that went missing meanwhile is still retry later', async () => {
    const sizes = [500, null];
    const request = jest.fn(async () => {
      throw new AppError('BAD_REQUEST');
    });
    const gateway = createFrameGateway({
      api: { request } as unknown as OnsiteApi,
      sizeOfUri: async () => sizes.shift() ?? null,
      signal: new AbortController().signal,
      sentAs: 'ana',
    });

    await expect(gateway.uploadFrame(FRAME, FILE)).rejects.toMatchObject({ code: 'UNKNOWN' });
  });
});

describe('what the screens ask', () => {
  it('reads today’s points as the person, and refuses an answer of another shape', async () => {
    const good = fakeApi({
      today: '2026-12-03',
      projectId: 'obra',
      points: [{ id: 'p', name: 'Entrada', hint: null, covered: true, referenceKey: 'ref-p' }],
    });
    expect(await createPhotoDayApi(good.api).fetchToday('ana')).toMatchObject({ today: '2026-12-03' });
    expect(good.request).toHaveBeenCalledWith(
      '/api/photo-points/today',
      expect.objectContaining({ sentAs: 'ana' }),
    );

    const bad = fakeApi({ today: 5 });
    await expect(createPhotoDayApi(bad.api).fetchToday('ana')).rejects.toMatchObject({ code: 'SERVER_ERROR' });
  });

  it('creates a point as the person, with its name, hint and photo', async () => {
    const { api, request } = fakeApi();

    await createPhotoDayApi(api).createPoint('ana', {
      id: 'p',
      projectId: 'obra',
      name: 'Entrada',
      hint: 'Desde el portón',
      photo: FILE,
    });

    const [path, init] = request.mock.calls[0] as unknown as [
      string,
      { sentAs: string; body: { getParts(): Array<{ fieldName: string }> } },
    ];
    expect(path).toBe('/api/photo-points');
    expect(init.sentAs).toBe('ana');
    expect(init.body.getParts().map(part => part.fieldName).sort()).toEqual([
      'file',
      'hint',
      'id',
      'name',
      'projectId',
    ]);
  });
});
