import type { Landing, LandingKind } from '../auth/access';

/**
 * Klima's own stack. Phase 1 has one room: `CASA` shows whatever the session
 * decides (the role's home, the restoring skeleton, «No tienes acceso.» or the
 * expired-session door). Phase 2 stacks «Hoy» and the rest above it.
 */
export enum OnsiteRoute {
  CASA = 'Casa',
}

export type OnsiteStackParams = {
  [OnsiteRoute.CASA]: undefined;
};

/** What Klima's first room shows: a screen that exists natively, or one of the session's own states. */
export type KlimaStart = Exclude<Landing, { kind: LandingKind.SIGNED_OUT }>;
