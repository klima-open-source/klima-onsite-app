/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import { AppError } from '~/core/errors';
import {
  DEFAULT_RETRY_AFTER_SECONDS,
  DEVICE_CLOSED_PHRASE,
  DeviceFailure,
  deviceProblemOf,
} from '../../../src/onsite/auth/device-failure';

function refusal(
  code: ConstructorParameters<typeof AppError>[0],
  httpStatus: number,
  payload?: Record<string, unknown>,
): AppError {
  return new AppError(code, undefined, {
    context: {
      method: 'POST',
      url: '/api/auth/native/device',
      httpStatus,
      payload,
    },
  });
}

describe('why the phone’s own account was not created', () => {
  it('a 400 is the security check, never a thing to retry as it is', () => {
    expect(deviceProblemOf(refusal('BAD_REQUEST', 400))).toEqual({
      failure: DeviceFailure.CAPTCHA,
      retryAfterSeconds: null,
    });
  });

  it('a 429 carries the wait the server named', () => {
    expect(
      deviceProblemOf(refusal('CONFLICT', 429, { retryAfterSeconds: 90 })),
    ).toEqual({
      failure: DeviceFailure.RATE_LIMITED,
      retryAfterSeconds: 90,
    });
  });

  it('a 429 with no usable wait still waits, a minute, never zero', () => {
    for (const payload of [
      undefined,
      {},
      { retryAfterSeconds: 0 },
      { retryAfterSeconds: 'pronto' },
    ]) {
      expect(
        deviceProblemOf(refusal('CONFLICT', 429, payload)).retryAfterSeconds,
      ).toBe(DEFAULT_RETRY_AFTER_SECONDS);
    }
  });

  it('the feature being off (404) and the server unable (503) are «not available»', () => {
    expect(deviceProblemOf(refusal('NOT_FOUND', 404)).failure).toBe(
      DeviceFailure.UNAVAILABLE,
    );
    expect(deviceProblemOf(refusal('SERVER_ERROR', 503)).failure).toBe(
      DeviceFailure.UNAVAILABLE,
    );
  });

  it('no signal, and a server that could not reach Supabase, are «offline»', () => {
    expect(deviceProblemOf(new AppError('NETWORK')).failure).toBe(
      DeviceFailure.OFFLINE,
    );
    expect(deviceProblemOf(refusal('NETWORK', 503)).failure).toBe(
      DeviceFailure.OFFLINE,
    );
  });

  it('anything else is «other», including what is not an AppError', () => {
    expect(deviceProblemOf(refusal('SERVER_ERROR', 500)).failure).toBe(
      DeviceFailure.OTHER,
    );
    expect(deviceProblemOf(new Error('boom')).failure).toBe(
      DeviceFailure.OTHER,
    );
  });

  // TEMPORARY (cédula y PIN): the device route whose phrase this reads is gone from the server; the phone is reworked
  // for the new way in and this test goes with it.
  it.skip('the typed 503 «Todavía no se reciben solicitudes» is «closed», and the phrase is still the server’s', () => {
    const closed = new AppError(
      'SERVER_ERROR',
      'Todavía no se reciben solicitudes. Intenta más adelante.',
      {
        context: { method: 'POST', url: '/device', httpStatus: 503 },
      },
    );
    expect(deviceProblemOf(closed).failure).toBe(DeviceFailure.CLOSED);
    expect(deviceProblemOf(refusal('SERVER_ERROR', 503)).failure).toBe(
      DeviceFailure.UNAVAILABLE,
    );
    const server = fs.readFileSync(
      path.resolve(
        __dirname,
        '..',
        '..',
        '..',
        'web',
        'server',
        'api',
        'auth',
        'native',
        'device.post.ts',
      ),
      'utf8',
    );
    expect(server).toContain(DEVICE_CLOSED_PHRASE);
  });
});
