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

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  body: {
    flex: 1,
    paddingHorizontal: SCREEN_GUTTER,
    justifyContent: 'center',
  },
  line: { marginTop: JORNADA_SPACE.md, alignItems: 'center' },
  gap: { height: JORNADA_SPACE.xl },
});

/**
 * «Buscando tu obra…»: the person reports, the phone has no copy of their
 * project and the server has not said yet. Never «Usa la web» in the
 * meantime; attendance is one tap away all along.
 */
export function ProjectLoadingScreen(props: {
  /** The last ask did not get through: it is tried again by itself. */
  offline: boolean;
  onMarkAttendance: () => void;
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
        {props.offline ? (
          <View style={styles.line}>
            <JText role={TextRole.BODY} tone={TextTone.SOFT}>
              {PROJECT_TEXTS.offline}
            </JText>
          </View>
        ) : null}
        <View style={styles.gap} />
        <BigActionButton
          label={SESSION_TEXTS.markAttendance.toUpperCase()}
          icon="log-in"
          variant={ButtonVariant.OUTLINE}
          size={ButtonSize.XL}
          onPress={props.onMarkAttendance}
        />
      </View>
    </View>
  );
}
