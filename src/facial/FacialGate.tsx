import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Feather from 'react-native-vector-icons/Feather';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../ui/BigActionButton';
import { JText } from '../ui/JText';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../ui/tokens';
import { GATE_SLOW_AFTER_MS, GATE_TEXTS } from './gate-texts';
import { databaseService } from './services/DatabaseService';
import { locationService } from './services/LocationService';
import { mlService } from './services/MLService';

export interface FacialGateProps {
  children: React.ReactNode;
  /** The way back the shell offers (to Hoy, to the board); absent when nobody is signed in. */
  onLeave?: () => void;
  leaveLabel?: string;
  /** «Tus reportes no se ven afectados.» under a failure: only for someone who reports. */
  reassureReports?: boolean;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: JORNADA_COLORS.fondo,
    paddingHorizontal: SCREEN_GUTTER,
    paddingVertical: JORNADA_SPACE.lg,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  line: { marginTop: JORNADA_SPACE.md, alignItems: 'center' },
  actions: { alignSelf: 'stretch', marginTop: JORNADA_SPACE.xl },
  gap: { height: JORNADA_SPACE.md },
});

function GateScreen(props: {
  onLeave?: () => void;
  leaveLabel?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <View style={styles.screen}>
      {props.onLeave && props.leaveLabel ? (
        <BigActionButton
          label={props.leaveLabel}
          variant={ButtonVariant.QUIET}
          size={ButtonSize.L}
          onPress={props.onLeave}
        />
      ) : null}
      <View style={styles.center}>{props.children}</View>
    </View>
  );
}

/** «VOLVER» without a shell to ask: the stack this module sits in. */
function GoBackButton(): React.JSX.Element {
  const navigation = useNavigation();
  return (
    <BigActionButton
      label={GATE_TEXTS.back}
      variant={ButtonVariant.OUTLINE}
      size={ButtonSize.L}
      onPress={() => navigation.goBack()}
    />
  );
}

/** The attendance module starts here: database, models and the warm GPS watch — only once someone opens it. */
export default function FacialGate(props: FacialGateProps): React.JSX.Element {
  const { children, onLeave, leaveLabel, reassureReports } = props;
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  // A result that belongs to an older attempt, or to a closed gate, is ignored.
  const attempt = useRef(0);

  const start = useCallback(async () => {
    attempt.current += 1;
    const mine = attempt.current;
    setInitError(null);
    setSlow(false);
    try {
      await Promise.all([databaseService.initialize(), mlService.loadModels()]);
      databaseService.purgeOldSyncedRegistros();
      if (attempt.current === mine) setReady(true);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (attempt.current === mine) setInitError(message);
    }
  }, []);

  useEffect(() => {
    start();
    return () => {
      attempt.current += 1;
    };
  }, [start]);

  // Keep a warm position watch while the app is in the foreground so a fresh GPS
  // fix is already cached by check-in (no "verificando ubicación" wait). No-op
  // without location permission; AppState 'active' re-arms after the user grants it
  // / returns to the app, and we stop it on background to save battery.
  useEffect(() => {
    locationService.startWatch();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') locationService.startWatch();
      else locationService.stopWatch();
    });
    return () => {
      sub.remove();
      locationService.stopWatch();
    };
  }, []);

  const loading = !ready && initError === null;
  useEffect(() => {
    if (!loading) return undefined;
    const timer = setTimeout(() => setSlow(true), GATE_SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [loading, ready]);

  if (initError !== null) {
    return (
      <GateScreen onLeave={onLeave} leaveLabel={leaveLabel}>
        <Feather
          name="alert-triangle"
          size={40}
          color={JORNADA_COLORS.peligro}
        />
        <View style={styles.line}>
          <JText role={TextRole.TITLE}>{GATE_TEXTS.failed}</JText>
        </View>
        {reassureReports ? (
          <View style={styles.line}>
            <JText role={TextRole.BODY}>{GATE_TEXTS.reportsSafe}</JText>
          </View>
        ) : null}
        <View style={styles.line}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {GATE_TEXTS.detail(initError)}
          </JText>
        </View>
        <View style={styles.actions}>
          <BigActionButton
            label={GATE_TEXTS.retry}
            variant={ButtonVariant.FILLED}
            size={ButtonSize.XL}
            onPress={start}
          />
          <View style={styles.gap} />
          {onLeave ? (
            <BigActionButton
              label={GATE_TEXTS.back}
              variant={ButtonVariant.OUTLINE}
              size={ButtonSize.L}
              onPress={onLeave}
            />
          ) : (
            <GoBackButton />
          )}
        </View>
      </GateScreen>
    );
  }

  if (!ready) {
    return (
      <GateScreen onLeave={onLeave} leaveLabel={leaveLabel}>
        <ActivityIndicator size="large" color={JORNADA_COLORS.marca} />
        <View style={styles.line}>
          <JText role={TextRole.HEADING}>{GATE_TEXTS.loading}</JText>
        </View>
        <View style={styles.line}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {GATE_TEXTS.loadingFirstTime}
          </JText>
        </View>
        {slow ? (
          <View style={styles.line}>
            <JText role={TextRole.BODY} tone={TextTone.SOFT}>
              {GATE_TEXTS.loadingSlow}
            </JText>
          </View>
        ) : null}
      </GateScreen>
    );
  }

  return <>{children}</>;
}
