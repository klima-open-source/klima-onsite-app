/**
 * @jest-environment node
 */
import { z } from 'zod';

type CryptoStub = {
  getRandomValues: (array: Uint8Array) => Uint8Array;
  randomUUID?: () => string;
};

function withCrypto<T>(stub: CryptoStub, run: () => T): T {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', {
    value: stub,
    configurable: true,
    writable: true,
  });
  try {
    return run();
  } finally {
    if (original) {
      Object.defineProperty(globalThis, 'crypto', original);
    } else {
      delete (globalThis as { crypto?: unknown }).crypto;
    }
  }
}

function loadPolyfills() {
  let loaded: typeof import('../../src/platform/polyfills') | undefined;
  jest.isolateModules(() => {
    loaded = require('../../src/platform/polyfills');
  });
  if (!loaded) throw new Error('polyfills did not load');
  return loaded;
}

describe('polyfills', () => {
  it('uuidFromBytes produces a v4 id the server accepts', () => {
    const { uuidFromBytes } = loadPolyfills();
    const bytes = new Uint8Array(16).fill(0xff);
    const id = uuidFromBytes(bytes);

    expect(z.guid().safeParse(id).success).toBe(true);
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    // The input is not rewritten, and the same bytes give the same id.
    expect(bytes.every(byte => byte === 0xff)).toBe(true);
    expect(uuidFromBytes(bytes)).toBe(id);
    expect(() => uuidFromBytes(new Uint8Array(15))).toThrow(RangeError);
  });

  it('defines randomUUID over getRandomValues when Hermes has none', () => {
    const stub: CryptoStub = {
      getRandomValues: array => {
        array.fill(0);
        return array;
      },
    };
    withCrypto(stub, () => {
      loadPolyfills();
      expect(stub.randomUUID?.()).toBe('00000000-0000-4000-8000-000000000000');
    });
  });

  it('an existing randomUUID is left alone', () => {
    const existing = () => 'native-id';
    const stub: CryptoStub = {
      getRandomValues: array => array,
      randomUUID: existing,
    };
    withCrypto(stub, () => {
      loadPolyfills();
      expect(stub.randomUUID).toBe(existing);
    });
  });
});
