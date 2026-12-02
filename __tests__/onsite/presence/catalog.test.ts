/**
 * @jest-environment node
 */
import path from 'path';
import { AppError } from '~/core/errors';
import type { PresenceFarm } from '~/features/visits/presence';
import { migrateOnsiteDb } from '../../../src/onsite/outbox/db';
import {
  ANDROID_GEOFENCE_LIMIT,
  ANDROID_GEOFENCE_SLOTS,
  CATALOG_MAX_AGE_MS,
  CATALOG_REFRESH_AFTER_MS,
  catalogDue,
  IOS_GEOFENCE_LIMIT,
  IOS_GEOFENCE_SLOTS,
  nearestFarms,
  refreshCatalog,
  usableFarms,
} from '../../../src/onsite/presence/catalog';
import { CatalogAnswerKind } from '../../../src/onsite/presence/gateway';
import type { PresenceGateway } from '../../../src/onsite/presence/gateway';
import { createPresenceStore } from '../../../src/onsite/presence/presence-store';
import type { PresenceOwnerStore } from '../../../src/onsite/presence/presence-store';
import { openNodeSqlite, tempDir } from '../../../test-support/node-sqlite';

jest.mock('~/core/logger', () => ({ logger: { error: jest.fn(() => '') } }));

const T0 = Date.parse('2026-12-02T14:00:00.000Z');
const EARTH_RADIUS_M = 6_371_000;
const HERE = { latitude: 9.5, longitude: -74.5 };

function north(metres: number) {
  return {
    latitude: HERE.latitude + ((metres / EARTH_RADIUS_M) * 180) / Math.PI,
    longitude: HERE.longitude,
  };
}

function farm(id: string, metresNorth: number, code = id): PresenceFarm {
  return { id, code, site: north(metresNorth), radiusM: 300 };
}

function ownerStore(): PresenceOwnerStore {
  const { db } = openNodeSqlite(path.join(tempDir(), 'onsite.db'));
  migrateOnsiteDb(db);
  return createPresenceStore(db).forOwner('ana');
}

function gatewayAnswering(
  farms: PresenceGateway['farms'],
): PresenceGateway & { asked: Array<string | null> } {
  const asked: Array<string | null> = [];
  return {
    asked,
    farms: async etag => {
      asked.push(etag);
      return farms(etag);
    },
    sendEvents: async () => [],
  };
}

describe('when the catalog is asked for again', () => {
  it('without one, at once; then not before the refresh time', () => {
    expect(catalogDue(null, T0)).toBe(true);
    const meta = { etag: '"v1"', fetchedAt: T0 };
    expect(catalogDue(meta, T0 + CATALOG_REFRESH_AFTER_MS - 1)).toBe(false);
    expect(catalogDue(meta, T0 + CATALOG_REFRESH_AFTER_MS)).toBe(true);
  });

  it('a catalog dated in the future (the clock went back) is asked for again', () => {
    expect(catalogDue({ etag: null, fetchedAt: T0 + 60_000 }, T0)).toBe(true);
  });
});

describe('refreshing the catalog', () => {
  it('a new catalog replaces the kept one, with its version', async () => {
    const store = ownerStore();
    store.replaceCatalog([farm('old', 0)], '"v1"', T0);
    const gateway = gatewayAnswering(async () => ({
      kind: CatalogAnswerKind.CHANGED,
      farms: [farm('a', 0), farm('b', 700)],
      etag: '"v2"',
    }));

    await refreshCatalog(store, gateway, T0 + CATALOG_REFRESH_AFTER_MS);

    expect(gateway.asked).toEqual(['"v1"']);
    expect(store.farms().map(f => f.id)).toEqual(['a', 'b']);
    expect(store.catalogMeta()).toEqual({
      etag: '"v2"',
      fetchedAt: T0 + CATALOG_REFRESH_AFTER_MS,
    });
  });

  it('an unchanged catalog keeps its farms and moves its time', async () => {
    const store = ownerStore();
    store.replaceCatalog([farm('a', 0)], '"v1"', T0);
    await refreshCatalog(
      store,
      gatewayAnswering(async () => ({ kind: CatalogAnswerKind.UNCHANGED })),
      T0 + 5,
    );
    expect(store.farms().map(f => f.id)).toEqual(['a']);
    expect(store.catalogMeta()).toEqual({ etag: '"v1"', fetchedAt: T0 + 5 });
  });

  it('an account that does not record entries is left with no farms, and asked again only later', async () => {
    const store = ownerStore();
    store.replaceCatalog([farm('a', 0)], '"v1"', T0);
    await expect(
      refreshCatalog(
        store,
        gatewayAnswering(async () => {
          throw new AppError('FORBIDDEN');
        }),
        T0 + 5,
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(store.farms()).toEqual([]);
    expect(store.catalogMeta()).toEqual({ etag: null, fetchedAt: T0 + 5 });
  });

  it('any other failure keeps what the phone had', async () => {
    const store = ownerStore();
    store.replaceCatalog([farm('a', 0)], '"v1"', T0);
    await expect(
      refreshCatalog(
        store,
        gatewayAnswering(async () => {
          throw new AppError('NETWORK');
        }),
        T0 + 5,
      ),
    ).rejects.toMatchObject({ code: 'NETWORK' });
    expect(store.farms().map(f => f.id)).toEqual(['a']);
    expect(store.catalogMeta()).toEqual({ etag: '"v1"', fetchedAt: T0 });
  });
});

describe('the farms the record judges by', () => {
  it('a catalog past its age is not used; none at all is no farm', () => {
    const store = ownerStore();
    expect(usableFarms(store, T0)).toEqual([]);
    store.replaceCatalog([farm('a', 0)], null, T0);
    expect(usableFarms(store, T0 + CATALOG_MAX_AGE_MS - 1)).toHaveLength(1);
    expect(usableFarms(store, T0 + CATALOG_MAX_AGE_MS)).toEqual([]);
  });
});

describe('the nearest farms, for the system’s geofence limit', () => {
  it('leaves room under each platform’s limit', () => {
    expect(ANDROID_GEOFENCE_LIMIT).toBe(100);
    expect(IOS_GEOFENCE_LIMIT).toBe(20);
    expect(ANDROID_GEOFENCE_SLOTS).toBeLessThan(ANDROID_GEOFENCE_LIMIT);
    expect(IOS_GEOFENCE_SLOTS).toBeLessThan(IOS_GEOFENCE_LIMIT);
  });

  it('picks the nearest, nearest first, whatever the catalog’s order', () => {
    const farms = [farm('far', 9000), farm('near', 100), farm('mid', 3000)];
    expect(nearestFarms(farms, HERE, 2).map(f => f.id)).toEqual([
      'near',
      'mid',
    ]);
    expect(nearestFarms(farms, HERE, 10).map(f => f.id)).toEqual([
      'near',
      'mid',
      'far',
    ]);
    expect(nearestFarms(farms, HERE, 0)).toEqual([]);
  });

  it('a tie goes to the lower code, then the lower id; farms without a point are never picked', () => {
    const farms: PresenceFarm[] = [
      farm('z', 500, 'B'),
      farm('y', 500, 'A'),
      farm('x', 500, 'A'),
      { id: 'none', code: '0', site: null, radiusM: 300 },
      { id: 'zero', code: '0', site: { latitude: 0, longitude: 0 }, radiusM: 300 },
    ];
    expect(nearestFarms(farms, HERE, 10).map(f => f.id)).toEqual([
      'x',
      'y',
      'z',
    ]);
  });
});
