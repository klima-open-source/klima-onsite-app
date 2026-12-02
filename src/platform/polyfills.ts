import 'react-native-get-random-values';

const UUID_BYTES = 16;

/** RFC 4122 v4 from 16 random bytes: what `today.ts` and the media ids need, and what the server's z.guid() accepts. */
export function uuidFromBytes(bytes: Uint8Array): string {
  if (bytes.length !== UUID_BYTES) {
    throw new RangeError(
      `A UUID needs ${UUID_BYTES} bytes, got ${bytes.length}.`,
    );
  }
  const copy = Uint8Array.from(bytes);
  copy[6] = 0x40 + (copy[6] % 0x10); // version 4
  copy[8] = 0x80 + (copy[8] % 0x40); // variant 10xx
  const hex = Array.from(copy, byte => byte.toString(16).padStart(2, '0'));
  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10).join(''),
  ].join('-');
}

interface RandomSource {
  getRandomValues(array: Uint8Array): Uint8Array;
  randomUUID?: () => string;
}

/**
 * Hermes has no `crypto.randomUUID`; the shared Klima code calls it on the
 * phone. This is the one file that touches the global: it goes through
 * `globalThis` (never the bare `crypto` the ESLint rule forbids elsewhere).
 */
function installRandomUuid(): void {
  const source = (globalThis as { crypto?: RandomSource }).crypto;
  if (!source || typeof source.randomUUID === 'function') return;
  source.randomUUID = () =>
    uuidFromBytes(source.getRandomValues(new Uint8Array(UUID_BYTES)));
}

installRandomUuid();

const MESSAGE_NO_SECURE_RANDOM =
  'This phone has no secure random generator: no id can be made.';

/**
 * A v4 UUID from the platform's secure random generator only
 * (`crypto.getRandomValues`, installed by `react-native-get-random-values`):
 * for ids that must never repeat across phones and people — a farm-entry fact
 * (its idempotency key) and the phone's id. Throws, never falls back to
 * `Math.random`: a fact not recorded beats a fact that collides.
 */
export function secureRandomUuid(): string {
  const source = (globalThis as { crypto?: RandomSource }).crypto;
  if (!source || typeof source.getRandomValues !== 'function') {
    throw new Error(MESSAGE_NO_SECURE_RANDOM);
  }
  return uuidFromBytes(source.getRandomValues(new Uint8Array(UUID_BYTES)));
}

/**
 * A fresh v4 UUID for the app's own ids (the outbox's runtime holder, a
 * capture's media id). Never throws: the engine's id first, then its random
 * bytes; if both are missing or fail (a native module that did not load),
 * `Math.random` stands in — an id that only has to differ from another, not
 * to be secret.
 */
export function randomUuid(): string {
  const source = (globalThis as { crypto?: RandomSource }).crypto;
  try {
    if (typeof source?.randomUUID === 'function') return source.randomUUID();
  } catch {
    // Falls through to the random bytes.
  }
  try {
    if (source) {
      return uuidFromBytes(source.getRandomValues(new Uint8Array(UUID_BYTES)));
    }
  } catch {
    // Falls through to Math.random.
  }
  return uuidFromBytes(
    new Uint8Array(UUID_BYTES).map(() => Math.floor(Math.random() * 256)),
  );
}
