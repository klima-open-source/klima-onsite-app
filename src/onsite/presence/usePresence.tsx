/**
 * The farm-entry record in the app: one controller for the runtime, mounted
 * under the session, wired to what moves it — the person (a sign-in, a
 * restore, a sign-out), the app coming to the front or going to the back
 * (`AppState`), and the network coming back (NetInfo).
 *
 * The record is for a signed-in person whose role records entries. Until
 * legal publishes the terms with the record's clause for every account, that
 * is the roles that must accept the terms (`termsRequiredFor`: the O&M
 * technician today), as the presence contract asks; adding a role there turns
 * it on for that role. Nobody else gets anything: no `onsite.db`, no dialog,
 * no reading.
 */
import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { AppState } from 'react-native';
import { termsRequiredFor } from '~/features/terms/text';
import {
  askLocationAccess,
  currentReading,
  hasLocationAccess,
  LOCATION_CHECK_ASKS,
  openAppSettings,
} from '../../platform/location';
import { isConnected, onConnectivityRegained } from '../../platform/net-state';
import { clockSignals } from '../../platform/clock';
import { secureRandomUuid } from '../../platform/polyfills';
import { SessionStatus } from '../auth/auth-service';
import { sentAsOf } from '../auth/session-kind';
import type { AuthState } from '../auth/auth-service';
import { useSession } from '../auth/SessionProvider';
import { setCaptureUnderWay } from './capture-hold';
import { platformGeofences } from './platform-geofences';
import {
  createPresenceController,
  PresenceChoice,
  PresenceIntroStep,
} from './presence-controller';
import type { PresenceController } from './presence-controller';
import { openPresenceStore } from './presence-db';
import { createPresenceSync } from './presence-sync';

/** The person the record is for: signed in, with a role that records entries. Null for anyone else. */
export function presenceOwner(state: AuthState): string | null {
  if (state.status !== SessionStatus.SIGNED_IN) return null;
  const { user } = state.profile;
  return termsRequiredFor(user.role) ? sentAsOf(user) : null;
}

const PresenceContext = createContext<{
  controller: PresenceController;
  withAppClosed: boolean;
} | null>(null);

export function PresenceProvider(props: {
  children: React.ReactNode;
}): React.JSX.Element {
  const { state, api, epoch } = useSession();
  const ownerId = presenceOwner(state);
  const owner = useRef(ownerId);

  const [context] = useState(() => {
    const geofences = platformGeofences();
    const sync = createPresenceSync({
      open: openPresenceStore,
      api,
      tokens: { epoch },
      ownerId: () => owner.current,
      isConnected,
      newId: secureRandomUuid,
    });
    const created = createPresenceController({
      open: openPresenceStore,
      sync: sync.run,
      location: {
        granted: hasLocationAccess,
        ask: askLocationAccess,
        fix: currentReading,
        checkAsks: LOCATION_CHECK_ASKS,
      },
      clock: clockSignals,
      geofences,
      ownerId: () => owner.current,
      isActive: () => AppState.currentState === 'active',
      newId: secureRandomUuid,
    });
    return {
      controller: created,
      withAppClosed: geofences.available,
    };
  });

  const { controller } = context;

  useEffect(() => {
    owner.current = ownerId;
    controller.sessionChanged();
  }, [controller, ownerId]);

  useEffect(() => {
    controller.attach();
    const appState = AppState.addEventListener('change', next => {
      // `inactive` (a system sheet over the app, the permission dialog) is neither.
      if (next === 'active') controller.setActive(true);
      if (next === 'background') controller.setActive(false);
    });
    const stopWatchingNetwork = onConnectivityRegained(() =>
      controller.networkBack(),
    );
    return () => {
      appState.remove();
      stopWatchingNetwork();
      // Never terminal: StrictMode rehearses this and Fast Refresh runs it.
      controller.detach();
    };
  }, [controller]);

  return (
    <PresenceContext.Provider value={context}>
      {props.children}
    </PresenceContext.Provider>
  );
}

export interface PresenceIntro {
  /** Which screen of «Antes de empezar» is due now (none, the cards, or the Android 11+ line). */
  step: PresenceIntroStep;
  /** The step due was asked for on «Qué registra la app»: it shows there, in place, not in the gate. */
  offered: boolean;
  /** Whether this build records with the app closed: the first card says so, or says «mientras usas la app». */
  withAppClosed: boolean;
  /** «ENTENDIDO, CONTINUAR»: keeps the answer, then the system's dialog. */
  accept(): Promise<void>;
  /** «Ahora no». */
  decline(): void;
  /** The Android 11+ line: on to the settings page, or not. */
  answerBackground(goOn: boolean): void;
}

function usePresenceContext(hook: string) {
  const value = useContext(PresenceContext);
  if (!value) {
    throw new Error(`${hook} needs a PresenceProvider above it.`);
  }
  const snapshot = useSyncExternalStore(
    value.controller.subscribe,
    value.controller.snapshot,
  );
  return { ...value, snapshot };
}

/** What the screens need of the record: which screen of «Antes de empezar» is due, and its answers. */
export function usePresenceIntro(): PresenceIntro {
  const { controller, withAppClosed, snapshot } =
    usePresenceContext('usePresenceIntro');
  return {
    step: snapshot.step,
    offered: snapshot.offered,
    withAppClosed,
    accept: controller.accept,
    decline: controller.decline,
    answerBackground: controller.answerBackground,
  };
}

/** The row of «Qué registra la app»: the person's answer, and the way to change it. */
export interface PresenceChoiceState {
  choice: PresenceChoice;
  /** Shows «Antes de empezar» again (for a person who said no). */
  turnOn(): void;
  /** Stops the record, closes what was open and removes the geofences. */
  turnOff(): void;
  /** The app's page in the phone's settings, to give the location back. */
  openSettings(): void;
}

/**
 * While `held` — a capture under way on a home (`useCaptureUnderWay`) — the
 * record runs nothing that can show a system dialog; what came due runs once
 * it is over. Let go when the caller goes away.
 */
export function usePresenceHold(held: boolean): void {
  const { controller } = usePresenceContext('usePresenceHold');
  useEffect(() => {
    controller.hold(held);
    // A transition's job in this runtime reads it too: its burst waits as well.
    setCaptureUnderWay(held);
  }, [controller, held]);
  useEffect(
    () => () => {
      controller.hold(false);
      setCaptureUnderWay(false);
    },
    [controller],
  );
}

export function usePresenceChoice(): PresenceChoiceState {
  const { controller, snapshot } = usePresenceContext('usePresenceChoice');
  return {
    choice: snapshot.choice,
    turnOn: controller.offerAgain,
    turnOff: controller.decline,
    openSettings: openAppSettings,
  };
}
