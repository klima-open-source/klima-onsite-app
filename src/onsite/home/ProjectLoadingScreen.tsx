import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import { ScreenHeader } from '../../ui/ScreenHeader';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { COPIED_TEXTS, PROJECT_TEXTS, SESSION_TEXTS } from './texts';
import { ProjectProblem } from './use-my-project';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  body: {
    flex: 1,
    paddingHorizontal: SCREEN_GUTTER,
    justifyContent: 'center',
  },
  line: { marginTop: JORNADA_SPACE.md, alignItems: 'center' },
  gap: { height: JORNADA_SPACE.xl },
  smallGap: { height: JORNADA_SPACE.md },
});

const PROBLEM_LINE: Record<ProjectProblem, string> = {
  [ProjectProblem.NO_CONNECTION]: PROJECT_TEXTS.noConnection,
  [ProjectProblem.SERVER]: PROJECT_TEXTS.serverError,
};

/**
 * «Buscando tu obra…»: the person reports, the phone has no copy of their
 * project and the server has not said yet. Never «Usa la web» in the
 * meantime; attendance is one tap away all along, and so is signing out —
 * like every room of Klima, a way in and a way out. Why the last ask failed
 * is said in its own words: no connection is not a server error.
 */
export function ProjectLoadingScreen(props: {
  problem: ProjectProblem | null;
  signingOut: boolean;
  onMarkAttendance: () => void;
  onSignOut: () => void;
}): React.JSX.Element {
  return (
    <View style={styles.screen}>
      <ScreenHeader title={COPIED_TEXTS.appName} />
      <View style={styles.body}>
        <ActivityIndicator size="large" color={JORNADA_COLORS.marca} />
        <View style={styles.line}>
          <JText role={TextRole.TITLE} accessibilityLiveRegion="polite">
            {PROJECT_TEXTS.looking}
          </JText>
        </View>
        {props.problem ? (
          <View style={styles.line}>
            <JText role={TextRole.BODY} tone={TextTone.SOFT}>
              {PROBLEM_LINE[props.problem]}
            </JText>
          </View>
        ) : null}
        <View style={styles.gap} />
        <BigActionButton
          label={SESSION_TEXTS.markAttendance.toUpperCase()}
          icon="log-in"
          variant={ButtonVariant.OUTLINE}
          size={ButtonSize.XL}
          disabled={props.signingOut}
          onPress={props.onMarkAttendance}
        />
        <View style={styles.smallGap} />
        <BigActionButton
          label={
            props.signingOut ? SESSION_TEXTS.signingOut : SESSION_TEXTS.signOut
          }
          variant={ButtonVariant.QUIET}
          size={ButtonSize.L}
          busy={props.signingOut}
          onPress={props.onSignOut}
        />
      </View>
    </View>
  );
}
