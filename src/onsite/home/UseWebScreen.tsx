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
import { OnsiteScreen } from '../navigation/screens';
import { openWebFor } from '../web-fallback';
import { SESSION_TEXTS, USE_WEB_TEXTS } from './texts';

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
 * «Por ahora, reporta en la web»: the pilot is off, or the native report is
 * not built yet. The web opens in the system browser, never a WebView; and
 * attendance stays one tap away.
 */
export function UseWebScreen(props: {
  onMarkAttendance: () => void;
  /** While signing out the way into attendance is shut: the session is about to end. */
  attendanceDisabled?: boolean;
}): React.JSX.Element {
  const [failed, setFailed] = useState(false);
  return (
    <View style={styles.screen}>
      <JText role={TextRole.TITLE_XL} accessibilityRole="header">
        {USE_WEB_TEXTS.title}
      </JText>
      <View style={styles.body}>
        <JText role={TextRole.BODY}>{USE_WEB_TEXTS.body}</JText>
      </View>
      <BigActionButton
        label={USE_WEB_TEXTS.open}
        variant={ButtonVariant.FILLED}
        size={ButtonSize.XL}
        onPress={async () => {
          setFailed(!(await openWebFor(OnsiteScreen.USA_LA_WEB)));
        }}
      />
      {failed ? (
        <View style={styles.body}>
          <JText
            role={TextRole.BODY}
            tone={TextTone.DANGER}
            accessibilityLiveRegion="polite"
          >
            {USE_WEB_TEXTS.openFailed}
          </JText>
        </View>
      ) : null}
      <View style={styles.gap} />
      <BigActionButton
        label={SESSION_TEXTS.markAttendance.toUpperCase()}
        icon="log-in"
        variant={ButtonVariant.OUTLINE}
        size={ButtonSize.XL}
        disabled={props.attendanceDisabled}
        onPress={props.onMarkAttendance}
      />
    </View>
  );
}
