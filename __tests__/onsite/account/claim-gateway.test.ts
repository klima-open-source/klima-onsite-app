/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import { AccountStatus, ClaimableRole } from '~/features/people/types';
import {
  ClaimRefusal,
  createClaimGateway,
  SERVER_PHRASES,
} from '../../../src/onsite/account/claim-gateway';
import type { ClaimRequest } from '../../../src/onsite/account/claim-gateway';
import { createOnsiteApi } from '../../../src/onsite/net/api';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const BASE = 'https://onsite.test';
const REQUEST: ClaimRequest = {
  cedula: '1234567890',
  name: 'Juan Pérez',
  company: 'Solé',
  role: ClaimableRole.STOREKEEPER,
  code: 'k7p-2qx',
  consentVersion: '2026-12-03',
};

function json(status: number, body: unknown): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
const refuse = (status: number, code: string, message: string) =>
  json(status, { status: code, message });

function setup(answer: Response | (() => Promise<Response>)) {
  const seen: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = jest.fn(async (input: unknown, init?: RequestInit) => {
    seen.push({ url: String(input), init: init ?? {} });
    return typeof answer === 'function' ? answer() : answer;
  });
  const api = createOnsiteApi({
    baseUrl: BASE,
    fetchImpl: fetchImpl as unknown as typeof fetch,
    tokens: {
      accessToken: async () => 'token',
      refresh: async () => null,
      epoch: () => 1,
    },
  });
  return { gateway: createClaimGateway(api), seen };
}

describe('the claim gateway', () => {
  it('sends the claim as the person, with the bearer and a JSON body, and a 204 is «received»', async () => {
    const t = setup(json(204, null));
    await expect(t.gateway.submit(REQUEST)).resolves.toEqual({
      received: true,
    });
    expect(t.seen[0].url).toBe(`${BASE}/api/auth/native/claim`);
    expect(t.seen[0].init.method).toBe('POST');
    expect(new Headers(t.seen[0].init.headers).get('authorization')).toBe(
      'Bearer token',
    );
    expect(JSON.parse(String(t.seen[0].init.body))).toEqual(REQUEST);
  });

  it.each([
    [
      400,
      'BAD_REQUEST',
      'Esa obra o ese código no existen. Revisa el código de la obra.',
      ClaimRefusal.UNKNOWN_CODE,
    ],
    [
      400,
      'BAD_REQUEST',
      'No pudimos recibir tu solicitud. Revisa tus datos e intenta otra vez.',
      ClaimRefusal.CHECK_DATA,
    ],
    [
      403,
      'FORBIDDEN',
      'Esta cuenta no puede pedir acceso.',
      ClaimRefusal.NOT_ALLOWED,
    ],
    [
      409,
      'CONFLICT',
      'Ya tienes una solicitud esperando aprobación.',
      ClaimRefusal.ALREADY_PENDING,
    ],
    [
      409,
      'CONFLICT',
      'La autorización de datos cambió. Actualiza la app y acéptala de nuevo.',
      ClaimRefusal.CONSENT_OUTDATED,
    ],
    [
      429,
      'CONFLICT',
      'Ya enviaste varias solicitudes hoy. Intenta mañana.',
      ClaimRefusal.TOO_MANY_TODAY,
    ],
    [
      429,
      'CONFLICT',
      'Escribiste varios códigos de obra incorrectos hoy. Intenta mañana.',
      ClaimRefusal.TOO_MANY_CODES,
    ],
    [
      429,
      'CONFLICT',
      'Hay muchas solicitudes en esa obra. Avisa al residente e intenta más tarde.',
      ClaimRefusal.QUEUE_FULL,
    ],
    [
      503,
      'SERVER_ERROR',
      'Todavía no se reciben solicitudes. Intenta más adelante.',
      ClaimRefusal.CLOSED,
    ],
    [
      503,
      'SERVER_ERROR',
      'La autorización de datos aún no está publicada. Intenta más adelante.',
      ClaimRefusal.CONSENT_MISSING,
    ],
    [500, 'SERVER_ERROR', 'El servidor falló.', ClaimRefusal.OTHER],
  ])('%s «%s» → %s', async (status, code, message, refusal) => {
    const t = setup(refuse(status, code, message));
    await expect(t.gateway.submit(REQUEST)).resolves.toEqual({
      received: false,
      refusal,
    });
  });

  it('no signal is its own refusal, so the screen says «sin señal» and keeps what was typed', async () => {
    const t = setup(() =>
      Promise.reject(new TypeError('Network request failed')),
    );
    await expect(t.gateway.submit(REQUEST)).resolves.toEqual({
      received: false,
      refusal: ClaimRefusal.OFFLINE,
    });
  });

  // TEMPORARY (cédula y PIN): the claim route this reads (`claim-outcome.ts`) is gone from the server; the phone is
  // reworked for the new way in and this test goes with the claim gateway.
  it.skip('every sentence it tells refusals apart by is still the server’s (the table of the claim route)', () => {
    const server = fs.readFileSync(
      path.resolve(
        __dirname,
        '..',
        '..',
        '..',
        'web',
        'server',
        'utils',
        'claim-outcome.ts',
      ),
      'utf8',
    );
    for (const phrase of Object.values(SERVER_PHRASES)) {
      expect([phrase, server.includes(phrase)]).toEqual([phrase, true]);
    }
  });

  it('cancels the pending claim with a JSON body (the route asks for one)', async () => {
    const t = setup(json(204, null));
    await t.gateway.cancel();
    expect(t.seen[0].url).toBe(`${BASE}/api/auth/native/claim/cancel`);
    expect(t.seen[0].init.method).toBe('POST');
    expect(new Headers(t.seen[0].init.headers).get('content-type')).toContain(
      'application/json',
    );
  });

  it('reads where the account stands, and what it does not know as none', async () => {
    expect(
      await setup(json(200, { account: 'pendiente' })).gateway.status(),
    ).toBe(AccountStatus.PENDING);
    expect(
      await setup(json(200, { account: null })).gateway.status(),
    ).toBeNull();
    expect(
      await setup(json(200, { account: 'algo_nuevo' })).gateway.status(),
    ).toBeNull();
  });

  it('an answer that is not a status is refused, not read as «none»', async () => {
    await expect(
      setup(json(200, { cuenta: 1 })).gateway.status(),
    ).rejects.toMatchObject({
      code: 'SERVER_ERROR',
    });
  });
});
