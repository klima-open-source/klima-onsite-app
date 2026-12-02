import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { User } from '~/types/user';
import { Card, CARD_TEXT, CardVariant } from '../../ui/Card';
import { JText } from '../../ui/JText';
import { MenuRow, MenuRowRole } from '../../ui/MenuRow';
import { ScreenHeader } from '../../ui/ScreenHeader';
import { StatusBand, BandTone } from '../../ui/StatusBand';
import {
  JORNADA_COLORS,
  JORNADA_SPACE,
  SCREEN_GUTTER,
  TextRole,
  TextTone,
} from '../../ui/tokens';
import { menuItems } from '../menu/menu';
import { MenuScreen } from '../menu/MenuScreen';
import { useMenuSelect } from '../menu/use-menu-select';
import { NATIVE_SCREENS } from '../navigation/native-screens';
import { NATIVE_APP_VERSION } from '../version';
import { projectLabel } from './casa';
import type { AttendanceSummary } from './casa';
import type { HomeProject } from './my-project';
import type { KlimaActions } from './KlimaCasa';
import {
  CASA_TEXTS,
  MY_RECORD_TEXTS,
  SESSION_TEXTS,
  USE_WEB_TEXTS,
} from './texts';
import { useSignOutState } from './sign-out';

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: JORNADA_COLORS.fondo },
  content: { paddingHorizontal: SCREEN_GUTTER, paddingTop: JORNADA_SPACE.lg },
  gap: { height: JORNADA_SPACE.md },
  line: { marginTop: JORNADA_SPACE.md },
});

/**
 * «Mi cuenta»: who is signed in, the rows the ☰ menu had (attendance, the
 * pages that still open in the browser, sign out) — the same rows, not
 * copies — the diagnostics in development builds, and the version.
 */
export function MyAccountScreen(props: {
  user: User;
  attendance: AttendanceSummary | null;
  /** The person's project, when one is known. */
  project: HomeProject | null;
  actions: KlimaActions;
  onBack: () => void;
}): React.JSX.Element {
  const { user, attendance, project, actions } = props;
  const insets = useSafeAreaInsets();
  const signOut = useSignOutState(actions.signOut);
  const { select, webFailed } = useMenuSelect({
    signingOut: signOut.signingOut,
    openAttendance: actions.openAttendance,
    signOut: signOut.run,
  });
  const items = menuItems({
    user,
    nativeScreens: NATIVE_SCREENS,
    attendance: attendance
      ? { profiles: attendance.profiles, ownerName: attendance.ownerName }
      : null,
  });
  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={MY_RECORD_TEXTS.accountTitle}
        back={
          signOut.signingOut
            ? undefined
            : { label: CASA_TEXTS.back, onPress: props.onBack }
        }
      />
      {signOut.signingOut ? (
        <StatusBand
          text={SESSION_TEXTS.signingOut}
          tone={BandTone.NEUTRAL}
          actions={[]}
        />
      ) : null}
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + JORNADA_SPACE.xl },
        ]}
      >
        <Card variant={CardVariant.PLAIN} title={user.name ?? user.email}>
          {user.name ? (
            <JText
              role={TextRole.BODY}
              tone={CARD_TEXT[CardVariant.PLAIN].body}
            >
              {user.email}
            </JText>
          ) : null}
        </Card>
        <View style={styles.gap} />
        {project ? (
          <>
            <Card variant={CardVariant.PLAIN} title={MY_RECORD_TEXTS.project}>
              <JText
                role={TextRole.BODY}
                tone={CARD_TEXT[CardVariant.PLAIN].body}
              >
                {projectLabel(project)}
              </JText>
            </Card>
            <View style={styles.gap} />
          </>
        ) : null}
        <MenuScreen
          items={items}
          signingOut={signOut.signingOut}
          onSelect={select}
        />
        {webFailed ? (
          <View style={styles.line}>
            <JText
              role={TextRole.BODY}
              tone={TextTone.DANGER}
              accessibilityLiveRegion="polite"
            >
              {USE_WEB_TEXTS.openFailed}
            </JText>
          </View>
        ) : null}
        {actions.openDiagnostics ? (
          <MenuRow
            icon="activity"
            label={MY_RECORD_TEXTS.diagnostics}
            role={MenuRowRole.BUTTON}
            disabled={signOut.signingOut}
            onPress={actions.openDiagnostics}
          />
        ) : null}
        <View style={styles.line}>
          <JText role={TextRole.BODY} tone={TextTone.SOFT}>
            {MY_RECORD_TEXTS.version(NATIVE_APP_VERSION)}
          </JText>
        </View>
      </ScrollView>
    </View>
  );
}
