/**
 * @jest-environment node
 */
import path from 'path';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import {
  createSqliteLease,
  OUTBOX_LEASE_TTL_MS,
} from '../../../src/onsite/outbox/lease';
import type { SqlDb } from '../../../src/onsite/outbox/sql';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn() } }));

const TTL = 15 * 60_000;

/** Two runtimes on one phone (the screen and a background task): two connections to one file. */
function twoRuntimes() {
  const file = path.join(tempDir(), 'onsite.db');
  const first = openNodeSqlite(file);
  migrateOnsiteDb(first.db);
  const second = openNodeSqlite(file);
  let now = Date.parse('2026-12-01T12:00:00.000Z');
  const clock = () => now;
  return {
    firstRaw: first.raw,
    secondRaw: second.raw,
    screen: createSqliteLease(first.db, clock),
    background: createSqliteLease(second.db, clock),
    db: first.db,
    advance: (ms: number) => {
      now += ms;
    },
    setClock: (at: number) => {
      now = at;
    },
    at: () => now,
  };
}

function storedLease(db: SqlDb) {
  return db.execute("SELECT value FROM onsite_kv WHERE key = 'outbox_lease'")
    .rows;
}

describe('createSqliteLease: one sender per phone, across runtimes', () => {
  it('a lease held by another runtime is refused until it is given back', () => {
    const phone = twoRuntimes();

    expect(phone.screen.acquire('screen', TTL)).toBe(true);
    expect(phone.background.acquire('background', TTL)).toBe(false);

    phone.screen.release('screen');
    expect(phone.background.acquire('background', TTL)).toBe(true);
    expect(phone.screen.acquire('screen', TTL)).toBe(false);
  });

  it('its holder renews it, and the renewal moves the expiry', () => {
    const phone = twoRuntimes();
    phone.screen.acquire('screen', TTL);

    phone.advance(TTL - 1_000);
    expect(phone.screen.acquire('screen', TTL)).toBe(true);
    phone.advance(5_000);

    // Past the first expiry, but renewed: still the screen's.
    expect(phone.background.acquire('background', TTL)).toBe(false);
  });

  it('a runtime that died holding it blocks the others only until it expires', () => {
    const phone = twoRuntimes();
    phone.screen.acquire('screen', TTL);

    phone.advance(TTL - 1);
    expect(phone.background.acquire('background', TTL)).toBe(false);
    phone.advance(1);
    expect(phone.background.acquire('background', TTL)).toBe(true);
  });

  it('a release by someone who does not hold it changes nothing', () => {
    const phone = twoRuntimes();
    phone.screen.acquire('screen', TTL);

    phone.background.release('background');

    expect(phone.background.acquire('background', TTL)).toBe(false);
  });

  it('a holder that lost its lease cannot give back the new holder’s', () => {
    const phone = twoRuntimes();
    phone.screen.acquire('screen', TTL);
    phone.advance(TTL);
    expect(phone.background.acquire('background', TTL)).toBe(true);

    phone.screen.release('screen');

    expect(phone.screen.acquire('screen', TTL)).toBe(false);
  });

  it('a lease from a clock that went back is not trusted to keep everyone out', () => {
    // Taken with the clock 3 h ahead; the phone corrects it. The lease would
    // otherwise look in force for 3 h 15 min.
    const phone = twoRuntimes();
    const right = phone.at();
    phone.setClock(right + 3 * 60 * 60_000);
    phone.screen.acquire('screen', TTL);

    phone.setClock(right);

    expect(phone.background.acquire('background', TTL)).toBe(true);
  });

  it('a shorter lease asked for by another runtime does not cut a longer one short', () => {
    const phone = twoRuntimes();
    phone.screen.acquire('screen', TTL);
    phone.advance(60_000);

    expect(phone.background.acquire('background', 30_000)).toBe(false);
  });

  it('an unreadable lease is no lease', () => {
    const phone = twoRuntimes();
    phone.db.execute('INSERT INTO onsite_kv (key, value) VALUES (?, ?)', [
      'outbox_lease',
      '{roto',
    ]);

    expect(phone.background.acquire('background', TTL)).toBe(true);
    expect(JSON.parse(String(storedLease(phone.db)[0]?.value))).toMatchObject({
      holder: 'background',
    });
  });

  it('asks for two minutes by default: a run killed mid-send blocks the next one that long, no more', () => {
    const phone = twoRuntimes();
    expect(OUTBOX_LEASE_TTL_MS).toBe(120_000);

    expect(phone.screen.acquire('screen')).toBe(true);
    phone.advance(OUTBOX_LEASE_TTL_MS - 1);
    expect(phone.background.acquire('background')).toBe(false);
    phone.advance(1);
    expect(phone.background.acquire('background')).toBe(true);
  });

  it('renew moves the expiry for its holder, and says false once the lease is someone else’s', () => {
    const phone = twoRuntimes();
    phone.screen.acquire('screen');

    phone.advance(OUTBOX_LEASE_TTL_MS - 1_000);
    expect(phone.screen.renew('screen')).toBe(true);
    phone.advance(OUTBOX_LEASE_TTL_MS - 1_000);
    expect(phone.background.acquire('background')).toBe(false);

    // The clock jumped past the expiry; the background runtime took it.
    phone.advance(OUTBOX_LEASE_TTL_MS);
    expect(phone.background.acquire('background')).toBe(true);
    expect(phone.screen.renew('screen')).toBe(false);
    expect(phone.screen.holds('screen')).toBe(false);
    expect(phone.background.holds('background')).toBe(true);
  });

  it('a run whose lease lapsed cannot renew it, even when nobody holds it now', () => {
    const phone = twoRuntimes();
    phone.screen.acquire('screen');

    phone.advance(OUTBOX_LEASE_TTL_MS);

    expect(phone.screen.renew('screen')).toBe(false);
    expect(phone.screen.holds('screen')).toBe(false);
    // Nothing was written by the failed renewal: a new run may take it.
    expect(phone.background.acquire('background')).toBe(true);
  });

  it('a frozen run that thaws after another run came and went cannot renew', () => {
    const phone = twoRuntimes();
    phone.screen.acquire('screen');

    // The screen's run freezes past its TTL; the background run takes the
    // lease, does everything and gives it back.
    phone.advance(OUTBOX_LEASE_TTL_MS + 1);
    expect(phone.background.acquire('background')).toBe(true);
    phone.background.release('background');

    expect(phone.screen.renew('screen')).toBe(false);
    expect(storedLease(phone.db)).toEqual([]);
    // A new run acquires again, as a new run.
    expect(phone.screen.acquire('screen')).toBe(true);
  });

  it('renew on a database another runtime keeps locked is false', () => {
    const phone = twoRuntimes();
    phone.screen.acquire('screen');
    phone.secondRaw.exec('BEGIN IMMEDIATE');

    expect(phone.screen.renew('screen')).toBe(false);

    phone.secondRaw.exec('COMMIT');
    expect(phone.screen.renew('screen')).toBe(true);
  });

  it('release gives it back only to its holder', () => {
    const phone = twoRuntimes();
    phone.screen.acquire('screen');

    phone.background.release('background');
    expect(phone.screen.holds('screen')).toBe(true);
    phone.screen.release('screen');

    expect(phone.screen.holds('screen')).toBe(false);
    expect(storedLease(phone.db)).toEqual([]);
  });

  it('holds is false once the lease expired, even if nobody took it', () => {
    const phone = twoRuntimes();
    phone.screen.acquire('screen');

    phone.advance(OUTBOX_LEASE_TTL_MS);

    expect(phone.screen.holds('screen')).toBe(false);
  });

  it('a database another runtime keeps locked means “not this run”, not an error', () => {
    const phone = twoRuntimes();
    phone.firstRaw.exec('BEGIN IMMEDIATE');

    expect(phone.background.acquire('background')).toBe(false);
    expect(phone.background.renew('background')).toBe(false);

    phone.firstRaw.exec('COMMIT');
    expect(phone.background.acquire('background')).toBe(true);
  });

  it('an error that is not a lock still surfaces', () => {
    const phone = twoRuntimes();
    phone.secondRaw.close();

    expect(() => phone.background.acquire('background')).toThrow();
  });

  it('refuses a lease with no time', () => {
    const phone = twoRuntimes();
    expect(() => phone.screen.acquire('screen', 0)).toThrow(RangeError);
    expect(storedLease(phone.db)).toEqual([]);
  });
});
