/**
 * @jest-environment node
 */
import {
  AVAILABILITY_CACHE_MS,
  claimsCanBeMade,
  createClaimAvailability,
} from '../../../src/onsite/account/claim-availability';

const BASE = 'https://onsite.test';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function setup(answer: () => Promise<Response>) {
  let now = 1_000;
  const seen: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = jest.fn(async (input: unknown, init?: RequestInit) => {
    seen.push({ url: String(input), init: init ?? {} });
    return answer();
  });
  const reader = createClaimAvailability({
    baseUrl: BASE,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    now: () => now,
  });
  return { reader, seen, fetchImpl, tick: (ms: number) => (now += ms) };
}

describe('whether claims can be made', () => {
  it('asks the open config route with no credentials and reads the two booleans', async () => {
    const t = setup(async () =>
      json({ claimsOpen: true, consentPublished: false }),
    );
    await expect(t.reader.read()).resolves.toEqual({
      claimsOpen: true,
      consentPublished: false,
    });
    expect(t.seen[0].url).toBe(`${BASE}/api/auth/native/config`);
    expect(t.seen[0].init.credentials).toBe('omit');
    expect(new Headers(t.seen[0].init.headers).get('authorization')).toBeNull();
  });

  it('is claimable only when open and published', () => {
    expect(claimsCanBeMade({ claimsOpen: true, consentPublished: true })).toBe(
      true,
    );
    expect(claimsCanBeMade({ claimsOpen: false, consentPublished: true })).toBe(
      false,
    );
    expect(claimsCanBeMade({ claimsOpen: true, consentPublished: false })).toBe(
      false,
    );
  });

  it('keeps the answer for the 30 s the server allows, then asks again', async () => {
    const t = setup(async () =>
      json({ claimsOpen: true, consentPublished: true }),
    );
    await t.reader.read();
    t.tick(AVAILABILITY_CACHE_MS - 1);
    await t.reader.read();
    expect(t.fetchImpl).toHaveBeenCalledTimes(1);
    t.tick(2);
    await t.reader.read();
    expect(t.fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('an answer that is not the two booleans is refused, never read as «open» or «closed»', async () => {
    await expect(
      setup(async () => json({ claimsOpen: 'sí' })).reader.read(),
    ).rejects.toMatchObject({
      code: 'SERVER_ERROR',
    });
  });

  it('no signal is a NETWORK error, so the caller can say it needs signal for this step', async () => {
    const t = setup(() =>
      Promise.reject(new TypeError('Network request failed')),
    );
    await expect(t.reader.read()).rejects.toMatchObject({ code: 'NETWORK' });
  });
});
