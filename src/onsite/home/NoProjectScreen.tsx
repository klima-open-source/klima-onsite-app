import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  BigActionButton,
  ButtonSize,
  ButtonVariant,
} from '../../ui/BigActionButton';
import { JText } from '../../ui/JText';
import {
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { NO_PROJECT_TEXTS, SESSION_TEXTS } from './texts';

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: SCREEN_GUTTER,
    justifyContent: 'center',
  },
  gap: { height: JORNADA_SPACE.md },
  body: { marginTop: JORNADA_SPACE.md, marginBottom: JORNADA_SPACE.xl },
});

/**
 * «Todavía no tienes obra asignada»: the person of the phone's own account has a role, and nothing to report on yet
 * (no project, or the report is not turned on for her). She has no web account, so the web is never the answer: she
 * asks her resident or the office, and asks again here, whenever. Attendance stays one tap away.
 */
export function NoProjectScreen(props: {
  onAskAgain: () => Promise<void>;
  onMarkAttendance: () => void;
  attendanceDisabled?: boolean;
}): React.JSX.Element {
  const [asking, setAsking] = useState(false);
  return (
    <View style={styles.screen}>
      <JText role={TextRole.TITLE_XL} accessibilityRole="header">
        {NO_PROJECT_TEXTS.title}
      </JText>
      <View style={styles.body}>
        <JText role={TextRole.BODY} tone={TextTone.SOFT}>
          {NO_PROJECT_TEXTS.body}
        </JText>
      </View>
      <BigActionButton
        label={NO_PROJECT_TEXTS.askAgain}
        variant={ButtonVariant.FILLED}
        size={ButtonSize.XL}
        busy={asking}
        onPress={() => {
          setAsking(true);
          props
            .onAskAgain()
            .catch(() => undefined)
            .finally(() => setAsking(false));
        }}
      />
      <View style={styles.gap} />
      <BigActionButton
        label={SESSION_TEXTS.markAttendance.toUpperCase()}
        icon="log-in"
        variant={ButtonVariant.OUTLINE}
        size={ButtonSize.L}
        disabled={props.attendanceDisabled}
        onPress={props.onMarkAttendance}
      />
    </View>
  );
}
